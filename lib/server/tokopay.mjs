import { createHash, timingSafeEqual } from 'node:crypto';

const channel = 'QRISREALTIME';
const endpoint = 'https://api.tokopay.id/v1/';

export function configured() {
  return !!(process.env.TOKOPAY_MERCHANT_ID && process.env.TOKOPAY_SECRET);
}

function signature(ref) {
  // Tokopay's required wire format. Never use the signature alone as proof of payment.
  return createHash('md5').update(`${process.env.TOKOPAY_MERCHANT_ID}:${process.env.TOKOPAY_SECRET}:${ref}`).digest('hex');
}

export function validCallback(body) {
  return configured() && /^TM[a-f0-9]{32}$/.test(body?.reff_id) &&
    body.data?.merchant_id===process.env.TOKOPAY_MERCHANT_ID && body.data.payment_channel===channel &&
    typeof body.signature==='string' && /^[0-9a-f]{32}$/i.test(body.signature) &&
    timingSafeEqual(Buffer.from(signature(body.reff_id),'hex'),Buffer.from(body.signature,'hex'));
}

export class MerchantAccessError extends Error {}

async function gateway(path,options) {
  if (!configured()) throw new Error('Gateway belum dikonfigurasi');
  const response=await fetch(endpoint+path,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8500)});
  if (response.status===401 || response.status===403) throw new MerchantAccessError();
  const reply=await response.json();
  const reason=reply?.error_msg || reply?.message || reply?.error;
  if (/unauthorized|invalid signature|signature (invalid|tidak valid)/i.test(reason)) throw new MerchantAccessError();
  if (!response.ok) throw new Error('Gateway tidak merespons');
  return reply;
}

export async function verifyMerchant() {
  const merchant_id=process.env.TOKOPAY_MERCHANT_ID;
  const digest=createHash('md5').update(`${merchant_id}:${process.env.TOKOPAY_SECRET}`).digest('hex');
  const reply=await gateway('merchant',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({merchant_id,signature:digest})
  });
  if (reply.status!==1 || reply.rc!==200) throw new Error('Merchant belum terverifikasi');
}

export async function createQR(order,customer) {
  const reply=await gateway('order',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({merchant_id:process.env.TOKOPAY_MERCHANT_ID,kode_channel:channel,
      reff_id:order.ref,amount:order.amount,signature:signature(order.ref),
      expired_ts:Math.floor(Date.parse(order.expires_at)/1000),
      customer_name:customer.slug,customer_email:customer.email,customer_phone:customer.phone,
      items:[{product_code:`TMAIL${order.months}`,name:`TMail Pro ${order.months} bulan`,price:order.amount}]})
  });
  const data=reply.data;
  const total=Number(data?.total_bayar);
  if (reply.status!=='Success' || !data?.trx_id || !Number.isSafeInteger(total) || total<order.amount ||
      !/^https:\/\/assets\.tokopay\.id\//.test(data.qr_link) || !/^https:\/\/pay\.tokopay\.id\//.test(data.pay_url)) {
    throw new Error('QRIS belum tersedia');
  }
  return {trx:data.trx_id,total,qr_url:data.qr_link,pay_url:data.pay_url};
}

export async function checkQR(order) {
  const query=new URLSearchParams({merchant_id:process.env.TOKOPAY_MERCHANT_ID,secret:process.env.TOKOPAY_SECRET,ref_id:order.ref});
  const reply=await gateway(`check-order?${query}`);
  const d=reply.data;
  if (reply.status!==1 || reply.rc!==200 || !d?.trx_id || d.merchant_id!==process.env.TOKOPAY_MERCHANT_ID ||
      d.reff_id!==order.ref || d.kode_channel!==channel || Number(d.nominal)!==order.amount ||
      !Number.isSafeInteger(Number(d.jumlah_bayar)) || Number(d.jumlah_bayar)<order.amount ||
      (order.trx && (order.trx!==d.trx_id || order.total!==Number(d.jumlah_bayar)))) {
    throw new Error('Data pembayaran tidak sesuai');
  }
  return {paid:['Success','Completed'].includes(d.status),failed:d.status==='Failed',trx:d.trx_id,total:Number(d.jumlah_bayar)};
}
