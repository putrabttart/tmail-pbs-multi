'use client';
import {useEffect,useState} from 'react';
import {rupiah,dateWIB,states} from '@/lib/billing';
import styles from './Billing.module.css';

function Confirmation({invoice}) {
  const message=`Halo Admin TMail, saya sudah membayar QRIS. Mohon periksa mutasi dan aktifkan langganan saya.\nWebsite: ${location.hostname}\nPaket: ${invoice.package_name} (${invoice.months} bulan)\nTotal: ${rupiah(invoice.total)}\nReferensi: ${invoice.ref}\nSaya akan lampirkan bukti pembayaran.`;
  return <a className="tm-primary" href={`https://wa.me/6282340915319?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><i className="bi bi-whatsapp"/> Konfirmasi via WhatsApp</a>;
}

export default function Billing({account,request}) {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [months,setMonths]=useState(null);
  const selectedPackage=data?.packages.find(p=>p.months===months);
  const [time,setTime]=useState(Date.now());
  const pending=data?.invoices.find(row=>row.state==='pending');
  const manual=pending?.method==='static';
  const remaining=pending?Math.max(0,Math.ceil((Date.parse(pending.expires_at)-time)/1000)):0;
  const end=data?.subscription.period_end;

  useEffect(()=>{
    const selected=Number(new URLSearchParams(location.search).get('bulan'));
    const controller=new AbortController();
    request('/api/platform/billing',{signal:controller.signal}).then(next=>{
      if (controller.signal.aborted) return;
      setMonths(selected || next.packages[0]?.months);
      setData(next);
    }).catch(e=>{
      if (!controller.signal.aborted) setError(e.message);
    });
    return ()=>controller.abort();
  },[request]);

  useEffect(()=>{
    if (!pending || busy) return;
    let running=false;
    const controller=new AbortController();
    const tick=setInterval(()=>setTime(Date.now()),1000);
    const poll=setInterval(async()=>{
      if (running || document.hidden) return;
      running=true;
      try {
        const next=await request('/api/platform/billing',{signal:controller.signal});
        if (!controller.signal.aborted) {
          setData(next);
          if (!next.invoices.some(row=>row.state==='pending')) setError('');
        }
      } catch (e) { if (!controller.signal.aborted) setError(e.message); }
      finally { running=false; }
    },manual?20000:8000);
    return ()=>{ controller.abort(); clearInterval(tick); clearInterval(poll); };
  },[pending?.ref,manual,request,busy]);

  async function submit(action,body) {
    setBusy(true); setError('');
    try {
      const next=await request('/api/platform/'+action,{method:'POST',body:JSON.stringify(body)});
      setData(next);
      if (action==='check-payment' && next.invoices.find(row=>row.ref===body.ref)?.state==='pending') setError('Pembayaran belum terkonfirmasi. Jika sudah membayar, tunggu dan jangan bayar ulang.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const updated=data?.enabled && (!account.enabled || end!==account.periodEnd);
  return <div className={styles.billing}>
    {error && <div className="alert alert-warning" role="alert">{error}</div>}
    {!data ? <p role="status">{error?'Muat ulang untuk mencoba kembali.':'Memuat langganan…'}</p>:<>
      <section className={`tm-card ${styles.status}`}>
        <div><h2>{data.enabled?`TMail ${data.subscription.plan.toUpperCase()} aktif`:end?'Masa aktif habis':'Aktifkan TMail Pro'}</h2>
          <p>{end?`${data.enabled?'Aktif hingga':'Berakhir pada'} ${dateWIB(end)}`:data.enabled?'Akses lama tanpa batas waktu. Tidak perlu membayar.':'Email sudah terverifikasi. Selesaikan pembayaran untuk membuka dashboard.'}</p>
        </div>
        {updated && <a className="tm-primary" href="/admin">Buka dashboard <i className="bi bi-arrow-right"/></a>}
      </section>
      {!data.enabled && <p>Selama belum aktif, inbox, email masuk, domain, dan API dijeda. Anda tetap dapat membayar atau melihat riwayat di sini.</p>}
      {pending ? <section className={`tm-card ${styles.payment}`}>
        <div><h2>Bayar dengan QRIS</h2><p>{pending.package_name} · {pending.months} bulan</p>
          {pending.total && <><p>Paket {rupiah(pending.amount)} · {manual?'Kode unik':'Biaya'} +{rupiah(pending.total-pending.amount)}</p><strong>{rupiah(pending.total)}</strong></>}
          <p>Referensi: {pending.ref}</p>
          {manual?<p>Pindai QRIS dan pastikan penerimanya <b>{pending.merchant_name}</b>. Bayar tepat sesuai total termasuk kode unik, tanpa pembulatan.</p>:<><p>Pindai sekali dengan aplikasi bank atau dompet digital. Pastikan totalnya sesuai. Halaman ini memeriksa pembayaran secara otomatis.</p>
          <button className="tm-secondary" disabled={busy} onClick={()=>submit('check-payment',{ref:pending.ref})}>Cek pembayaran</button></>}
        </div>
        {remaining>0 && (pending.qr_url || pending.pay_url) ? <div className="text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {pending.qr_url?<img src={pending.qr_url} alt="QRIS untuk pembayaran TMail" referrerPolicy="no-referrer"/>:<p>Buka halaman Tokopay untuk melihat kode QRIS.</p>}
          <p>Sisa waktu {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</p>
          {pending.pay_url && <a className="tm-primary" href={pending.pay_url} target="_blank" rel="noreferrer">Buka di Tokopay <i className="bi bi-box-arrow-up-right"/></a>}
        </div>:<p>{remaining?'Menyiapkan QRIS…':'Waktu pembayaran habis. Jangan pindai kode ini.'}</p>}
        {manual && <div className="w-100 border-top pt-3">
          <p>Sudah membayar? Kirim pesan dan lampirkan bukti pembayaran. Paket aktif setelah admin memeriksa dana masuk.</p>
          <Confirmation invoice={pending}/>
        </div>}
      </section>:(!data.enabled || end) && !updated && <form className="tm-card p-4" onSubmit={e=>{
        e.preventDefault();
        if (!selectedPackage || !data.available || busy) return;
        submit('checkout',{months,method:data.method,revision:selectedPackage.revision,phone:new FormData(e.currentTarget).get('phone')});
      }}>
        <h2>{data.enabled?'Perpanjang langganan':'Pilih durasi langganan'}</h2>
        <p>25 domain khusus, alias email, inbox dengan PIN, dan akses API. Siapkan domain email sendiri.</p>
        <div className={styles.options}>{data.packages.map(p=><button type="button" key={p.months} aria-pressed={months===p.months} onClick={()=>setMonths(p.months)}>
          {p.name} · {p.months} bulan <strong>{rupiah(p.amount)}</strong></button>)}</div>
        <p>{data.enabled?'Sisa masa aktif tetap dihitung. ':''}Bayar satu kali, tanpa perpanjangan otomatis.</p>
        {!selectedPackage?<p role="status">Pilih paket yang tersedia untuk melanjutkan.</p>:data.available && data.method==='static'?<>
          <p>Harga paket ditambah kode unik Rp1–Rp999. Lihat total sebelum membayar, lalu konfirmasi lewat WhatsApp ke 082340915319.</p>
          <button className="tm-primary" disabled={busy}>{busy?'Membuat tagihan…':'Buat QRIS + kode unik'}</button>
        </>:data.available?<><label htmlFor="phone" className="fw-bold mb-2">Nomor HP untuk Tokopay</label>
          <input className="form-control mb-3" id="phone" name="phone" type="tel" autoComplete="tel" pattern="(08|[+]?628)[0-9]{7,12}" placeholder="081234567890" required/>
          <button className="tm-primary" disabled={busy}>{busy?'Membuat tagihan…':`Buat QRIS · ${rupiah(selectedPackage.amount)}`}</button>
        </>:<div className="alert alert-warning mb-0">QRIS belum tersedia. Untuk aktivasi manual, hubungi pengelola TMail dan sebutkan website <b>{location.hostname}</b> serta paket <b>{selectedPackage.name} · {months} bulan ({rupiah(selectedPackage.amount)})</b>.</div>}
      </form>}
      <section className="tm-card p-4"><h2>Riwayat pembayaran</h2>
        {!data.invoices.length && <p>Belum ada tagihan.</p>}
        {data.invoices.map(row=><article key={row.ref} className={styles.row}>
          <div><b>{row.package_name} · {row.months} bulan · {rupiah(row.total||row.amount)}</b><small>{row.ref} · {dateWIB(row.created_at)}</small>
            {row.valid_until && <small>Masa aktif setelah transaksi: {dateWIB(row.valid_until)}</small>}</div>
          <span>{states[row.state]}</span>
          {row.state==='expired' && (row.method==='static'?<Confirmation invoice={row}/>:<button className="tm-secondary" disabled={busy||!data.tokopay} onClick={()=>submit('check-payment',{ref:row.ref})}>Sudah bayar? Cek</button>)}
        </article>)}
      </section>
    </>}
  </div>;
}
