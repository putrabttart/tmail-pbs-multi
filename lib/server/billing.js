import { platform,result,limit,HttpError,base,origin,siteHost } from './platform';
import { checkQR,createQR,validCallback,configured,MerchantAccessError,OrderError } from './tokopay.mjs';
import { hasAccess,dateWIB,rupiah } from '../billing';
import { renderQR,staticMerchant } from './qris.mjs';

const fields='ref,tenant_id,package_name,months,amount,total,state,created_at,expires_at,paid_at,valid_until,method,merchant_name';
export async function paymentSettings() {
  const settings=await result(platform().from('billing_settings').select('method,merchant,revision').single());
  return {...settings,available:settings.method==='static'?!!settings.merchant:configured()};
}

export async function savePayment(actor,{method,qris,revision}) {
  if (!['static','tokopay'].includes(method) || typeof qris!=='string' || !Number.isSafeInteger(revision)) throw new HttpError(400,'Periksa metode pembayaran.');
  if (method==='tokopay' && !configured()) throw unavailable();
  const text=qris.trim();
  let merchant=null;
  if (text) {
    try { merchant=staticMerchant(text); }
    catch { throw new HttpError(400,'String QRIS statis Indonesia tidak valid. Salin seluruh isi QR asli beserta CRC, tanpa biaya tambahan.'); }
  }
  const {error}=await platform().rpc('save_payment_method',{p_actor:actor.id,p_method:method,p_qris:text||null,p_merchant:merchant,p_revision:revision});
  if (error) throw new HttpError(409,'Periksa QRIS dan muat ulang pengaturan sebelum menyimpan kembali.');
  return {ok:true};
}

export async function approvePayment(actor,{ref,total,reference}) {
  if (typeof ref!=='string' || !/^TM[a-f0-9]{32}$/.test(ref) || !Number.isInteger(total) || total<1000 || total>10000999) throw new HttpError(400,'Periksa nomor tagihan dan nominal.');
  const paymentReference=typeof reference==='string'?reference.trim().toUpperCase():'';
  if (!/^[A-Z0-9][A-Z0-9._/-]{5,79}$/.test(paymentReference)) throw new HttpError(400,'Masukkan nomor transaksi dari mutasi QRIS (6–80 karakter).');
  const {error}=await platform().rpc('approve_static_payment',{p_actor:actor.id,p_ref:ref,p_total:total,p_reference:paymentReference});
  if (error?.code==='23505') throw new HttpError(409,'Nomor transaksi ini sudah digunakan untuk tagihan lain.');
  if (error?.message==='Invalid invoice') throw new HttpError(409,'Tagihan atau jumlah pembayaran tidak cocok.');
  if (error?.message==='Already paid') throw new HttpError(409,'Tagihan ini sudah lunas.');
  if (error?.code==='22023') throw new HttpError(409,'Website ini sudah memiliki akses tanpa batas waktu.');
  if (error) throw new HttpError(503,'Pembayaran belum dapat diverifikasi. Muat ulang sebelum mencoba lagi.');
  return {ok:true};
}
export async function packages(includeInactive=false) {
  let query=platform().from('billing_packages').select('months,name,amount,active,revision').order('months');
  if (!includeInactive) query=query.eq('active',true);
  return result(query);
}

export async function savePackage(actor,{months,name,amount,active,revision}) {
  if (!Number.isInteger(months) || months<1 || months>36 || typeof name!=='string' || !name.trim() || name.trim().length>48 ||
      !Number.isInteger(amount) || amount<1000 || amount>10000000 || typeof active!=='boolean' || !Number.isSafeInteger(revision) || revision<0) {
    throw new HttpError(400,'Periksa nama, durasi (1–36 bulan), dan harga (Rp1.000–Rp10.000.000).');
  }
  const {error}=await platform().rpc('save_package',{p_actor:actor.id,p_months:months,p_name:name.trim(),p_amount:amount,p_active:active,p_revision:revision});
  if (error?.message==='Last package') throw new HttpError(409,'Minimal satu paket harus tetap aktif.');
  if (error?.message==='Conflict') throw new HttpError(409,'Durasi sudah ada atau paket telah diubah. Muat ulang untuk melihat data terbaru.');
  if (error) throw new HttpError(503,'Paket tidak dapat disimpan.');
  return {ok:true};
}
const orders=()=>platform().from('billing_orders');
const unavailable=()=>new HttpError(503,'Pembayaran QRIS belum tersedia. Hubungi pengelola Emailqu.ID.');
const now=()=>new Date().toISOString();

export async function ownerBilling(site) {
  const subscription=await result(platform().from('subscriptions').select('status,period_end,plan').eq('tenant_id',site.id).single());
  const history=await result(orders().select(fields+',qr_url,pay_url,qris_snapshot').eq('tenant_id',site.id).order('created_at',{ascending:false}).limit(20));
  const invoices=await Promise.all(history.map(async ({qr_url,pay_url,qris_snapshot,...row})=>{
    if (row.state!=='pending') return row;
    if (Date.parse(row.expires_at)<=Date.now()) return {...row,state:'expired'};
    if (row.method==='static') return {...row,qr_url:await renderQR(qris_snapshot,row.total)};
    return {...row,qr_url,pay_url};
  }));
  const pending=invoices.find(row=>row.state==='pending');
  if (pending?.method==='tokopay' && configured() && Date.parse(pending.created_at)<Date.now()-8000) {
    const claim=await result(orders().update({checked_at:now()}).eq('ref',pending.ref).eq('state','pending')
      .or(`checked_at.is.null,checked_at.lt.${new Date(Date.now()-7500).toISOString()}`).select('*').maybeSingle());
    if (claim) {
      try {
        if (await reconcile(claim)!=='pending') return ownerBilling(site);
      } catch (error) {
        if (error.status!==502) throw error;
      }
    }
  }
  const {method,available}=await paymentSettings();
  return {subscription,enabled:hasAccess(subscription)&&site.status==='active',invoices,available,method,tokopay:configured(),packages:await packages()};
}

export async function checkout(site,{months,phone,revision,method}) {
  const settings=await paymentSettings();
  if (method!==settings.method) throw new HttpError(409,'Metode pembayaran berubah. Muat ulang halaman.');
  if (!settings.available) throw unavailable();
  if (site.status!=='active' || (site.enabled && !site.subscriptions.period_end)) throw new HttpError(403,'Website tidak dapat ditagih.');
  if (!Number.isInteger(months)) throw new HttpError(400,'Pilih durasi paket.');
  if (method==='tokopay' && (typeof phone!=='string' || !/^(?:08|\+?628)\d{7,12}$/.test(phone))) throw new HttpError(400,'Masukkan nomor HP Indonesia yang valid.');
  const item=(await packages()).find(p=>p.months===months);
  if (!item || item.revision!==revision) throw new HttpError(409,'Paket telah berubah. Muat ulang dan periksa harga sebelum melanjutkan.');
  await limit(`order:${site.id}`,4);
  const customer=method==='tokopay'?await result(platform().from('site_directory').select('email,slug').eq('id',site.id).single()):null;
  await result(orders().update({state:'expired',qr_url:null,pay_url:null}).eq('tenant_id',site.id).eq('state','pending').lte('expires_at',now()));
  const {data:order,error}=await orders().insert({tenant_id:site.id,months,amount:item.amount,package_name:item.name,method}).select().single();
  if (error?.message==='No codes') throw new HttpError(503,'Kode unik sedang penuh. Hubungi pengelola Emailqu.ID.');
  if (error?.message==='Method changed') throw new HttpError(409,'Metode pembayaran berubah. Muat ulang halaman.');
  if (error?.code==='P0001') throw new HttpError(409,'Paket telah berubah. Muat ulang untuk melihat harga terbaru.');
  if (error?.code==='23505') return ownerBilling(site);
  if (error) throw new HttpError(503,'Tagihan tidak dapat dibuat.');
  if (method==='static') return ownerBilling(site);
  let qr;
  try {
    qr=await createQR(order,{...customer,phone:phone.replace(/^\+?62/,'0'),redirectUrl:`${origin(siteHost(site))}/admin`});
  } catch (error) {
    // The merchant may have accepted a timed-out request. Keep its reference for reconciliation.
    await result(orders().update({state:'expired'}).eq('ref',order.ref).eq('state','pending'));
    const reason=error instanceof MerchantAccessError?'merchant':error instanceof OrderError?error.message:'network';
    console.warn('Tokopay checkout:',reason);
    if (reason==='merchant') throw new HttpError(503,'Tokopay menolak akses merchant. Hubungi pengelola Emailqu.ID untuk memeriksa konfigurasi pembayaran.');
    if (reason==='payload') throw new HttpError(503,'Tokopay menolak format tagihan QRIS. Hubungi pengelola Emailqu.ID.');
    if (reason==='amount') throw new HttpError(422,'Nominal paket di luar batas pembayaran Tokopay. Hubungi pengelola Emailqu.ID.');
    if (reason==='customer') throw new HttpError(422,'Tokopay menolak data pelanggan. Periksa nomor HP dan email akun.');
    if (reason==='channel') throw new HttpError(503,'Kanal QRIS ditolak Tokopay. Hubungi pengelola Emailqu.ID.');
    throw new HttpError(503,'QRIS tidak dapat dibuat. Jangan bayar sebelum kode muncul. Coba lagi nanti.');
  }
  await result(orders().update(qr).eq('ref',order.ref).eq('state','pending').is('trx',null));
  return ownerBilling(site);
}

async function reconcile(order) {
  if (order.method!=='tokopay') throw new HttpError(409,'Tagihan ini harus diverifikasi admin.');
  if (['paid','failed'].includes(order.state)) return order.state;
  let status;
  try { status=await checkQR(order); }
  catch { throw new HttpError(502,'Status Tokopay belum dapat dikonfirmasi. Jika sudah membayar, jangan bayar lagi.'); }
  if (!order.trx && status.paid) {
    const bound=await result(orders().update({trx:status.trx,total:status.total}).eq('ref',order.ref).is('trx',null).select('ref').maybeSingle());
    if (!bound) {
      const current=await result(orders().select('trx,total').eq('ref',order.ref).single());
      if (current.trx!==status.trx || current.total!==status.total) throw new HttpError(409,'Transaksi tidak cocok.');
    }
  }
  if (status.paid) {
    await result(platform().rpc('extend_access',{p_site:order.tenant_id,p_months:order.months,p_ref:order.ref,p_actor:null}));
    return 'paid';
  }
  if (status.failed || Date.parse(order.expires_at)<=Date.now()) {
    const state=status.failed?'failed':'expired';
    await result(orders().update({state,qr_url:null,pay_url:null}).eq('ref',order.ref).eq('state','pending'));
    return state;
  }
  return 'pending';
}

export async function verifyOrder(ref,site) {
  if (!configured()) throw unavailable();
  if (typeof ref!=='string'||!/^TM[a-f0-9]{32}$/.test(ref)) throw new HttpError(400,'Referensi tidak valid.');
  let query=orders().select('*').eq('ref',ref);
  if (site) query=query.eq('tenant_id',site.id);
  const order=await result(query.maybeSingle());
  if (!order) throw new HttpError(404,'Tagihan tidak ditemukan.');
  await limit(`check:${order.ref}`,12);
  return reconcile(order);
}

export async function callback(body) {
  if (!validCallback(body)) throw new HttpError(403,'Callback tidak valid.');
  const order=await result(orders().select('*').eq('method','tokopay').eq('ref',body.reff_id).maybeSingle());
  if (!order || !['Success','Completed'].includes(body.status) || typeof body.reference!=='string' || !body.reference ||
      !Number.isSafeInteger(Number(body.data.total_dibayar)) || Number(body.data.total_dibayar)<order.amount ||
      (order.trx && (order.trx!==body.reference || Number(body.data.total_dibayar)!==order.total))) throw new HttpError(409,'Tagihan tidak cocok.');
  if (order.state==='paid') return;
  await limit(`hook:${order.ref}`,10);
  if (await reconcile(order)!=='paid') throw new HttpError(409,'Menunggu verifikasi.');
}

export async function adminBilling(page,{search,state}) {
  const start=page*50;
  let query=orders().select(fields+',trx,payment_reference,tenants!inner(slug)').order('created_at',{ascending:false}).order('ref').range(start,start+50);
  if (state) {
    if (!['pending','expired','paid','failed'].includes(state)) throw new HttpError(400,'Status tagihan tidak valid.');
    query=query.eq('state',state);
  }
  if (search) {
    const term=search.trim().toLowerCase();
    if (/^tm[a-f0-9]{32}$/.test(term)) query=query.eq('ref','TM'+term.slice(2));
    else if (/^(?:rp\s*)?\d+(?:\.\d{3})*$/.test(term)) {
      const total=Number(term.replace(/\D/g,''));
      if (total<1 || total>2147483647) throw new HttpError(400,'Nominal pencarian tidak valid.');
      query=query.eq('total',total);
    } else {
      const slug=term.endsWith('.'+base)?term.slice(0,-base.length-1):term;
      if (!/^[a-z0-9-]{1,63}$/.test(slug)) throw new HttpError(400,'Cari dengan referensi lengkap, subdomain, atau nominal.');
      query=query.eq('tenants.slug',slug);
    }
  }
  const [rows,settings]=await Promise.all([result(query),paymentSettings()]);
  return {orders:rows.slice(0,50),more:rows.length>50,settings,available:configured(),email:!!(process.env.RESEND_API_KEY && process.env.BILLING_FROM)};
}

async function notify(item) {
  const db=platform();
  const claim=await result(db.from('billing_notices').update({retry_at:new Date(Date.now()+600000).toISOString()})
    .eq('key',item.key).is('sent_at',null).lte('retry_at',now()).select('key').maybeSingle());
  if (!claim) return;
  const site=await result(db.from('site_directory').select('email,slug').eq('id',item.tenant_id).single());
  const sub=await result(db.from('subscriptions').select('period_end').eq('tenant_id',item.tenant_id).single());
  const end=dateWIB(item.period_end);
  const payment=item.kind==='paid';
  if (!payment && (Date.parse(sub.period_end)!==Date.parse(item.period_end) || (item.kind==='reminder' && Date.parse(item.period_end)<=Date.now()))) {
    await result(db.from('billing_notices').delete().eq('key',item.key));
    return;
  }
  const title={paid:'Pembayaran Emailqu.ID diterima',reminder:'Langganan Emailqu.ID segera berakhir',expired:'Langganan Emailqu.ID berakhir'}[item.kind];
  const order=payment?await result(orders().select('months,total').eq('ref',item.ref).single()):null;
  const text=payment?`Pembayaran ${rupiah(order.total)} untuk ${order.months} bulan berhasil. Referensi ${item.ref}. Masa aktif setelah pembayaran: ${end}.`:
    `Masa aktif ${siteHost(site)} ${item.kind==='expired'?'berakhir':'akan berakhir'} pada ${end}. Perpanjang melalui menu Langganan untuk menggunakan inbox kembali. Tidak ada debit otomatis.`;
  const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(7000),
    headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':item.key},
    body:JSON.stringify({from:process.env.BILLING_FROM,to:[site.email],subject:title,text:`${text}\n\nDashboard: ${origin(siteHost(site))}/admin`})});
  if (!response.ok) throw new Error('Resend unavailable');
  await result(db.from('billing_notices').update({sent_at:now()}).eq('key',item.key));
}

export async function maintainBilling() {
  await result(platform().rpc('billing_maintenance'));
  const jobs=[];
  if (configured()) {
    const due=await result(orders().select('*').eq('method','tokopay').in('state',['pending','expired']).gt('expires_at',new Date(Date.now()-86400000).toISOString())
      .or(`checked_at.is.null,checked_at.lt.${new Date(Date.now()-120000).toISOString()}`).order('checked_at',{nullsFirst:true}).limit(8));
    for (const row of due) jobs.push((async()=>{
      await result(orders().update({checked_at:now()}).eq('ref',row.ref));
      await reconcile(row);
    })());
  }
  if (process.env.RESEND_API_KEY && process.env.BILLING_FROM) {
    const notices=await result(platform().from('billing_notices').select('*').is('sent_at',null).lte('retry_at',now()).order('created_at').limit(2));
    for (const item of notices) jobs.push(notify(item));
  }
  const results=await Promise.allSettled(jobs);
  return {processed:results.length,failed:results.filter(r=>r.status==='rejected').length};
}
