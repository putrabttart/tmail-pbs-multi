'use client';
import {useEffect,useState} from 'react';
import {rupiah,dateWIB,states,paymentMethods} from '@/lib/billing';
import styles from './Billing.module.css';

function Confirmation({invoice}) {
  const message=`Halo Admin Emailqu.ID, saya sudah membayar QRIS. Mohon periksa mutasi dan aktifkan langganan saya.\nWebsite: ${location.hostname}\nPaket: ${invoice.package_name} (${invoice.months} bulan)\nTotal: ${rupiah(invoice.total)}\nReferensi: ${invoice.ref}\nSaya akan lampirkan bukti pembayaran.`;
  return <a className="tm-primary" href={`https://wa.me/6282340915319?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><i className="bi bi-whatsapp"/> Konfirmasi via WhatsApp</a>;
}

export default function Billing({account,request}) {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [months,setMonths]=useState(null);
  const selectedPackage=data?.packages.find(p=>p.months===months);
  const [time,setTime]=useState(Date.now);
  const pending=data?.invoices.find(row=>row.state==='pending');
  const pendingRef=pending?.ref;
  const manual=pending?.method==='static';
  const remaining=pending?Math.max(0,Math.ceil((Date.parse(pending.expires_at)-time)/1000)):0;
  const end=data?.subscription.period_end;

  useEffect(()=>{
    const selected=Number(new URLSearchParams(location.search).get('bulan'));
    const controller=new AbortController();
    request('/api/platform/billing',{signal:controller.signal}).then(next=>{
      if (controller.signal.aborted) return;
      setMonths(next.packages.some(item=>item.months===selected)?selected:next.packages[0]?.months);
      setData(next);
    }).catch(e=>{
      if (!controller.signal.aborted) setError(e.message);
    });
    return ()=>controller.abort();
  },[request]);

  useEffect(()=>{
    if (!pendingRef || busy) return;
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
  },[pendingRef,manual,request,busy]);

  async function submit(action,body) {
    setBusy(true); setError('');
    try {
      const next=action==='billing'?await request('/api/platform/billing'):
        await request('/api/platform/'+action,{method:'POST',body:JSON.stringify(body)});
      setTime(Date.now());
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
        <div><span className={styles.eyebrow}>STATUS LANGGANAN</span>
          <h2>{data.enabled?`Emailqu.ID ${data.subscription.plan.toUpperCase()}`:end?'Langganan berakhir':'Aktifkan Emailqu.ID Pro'}</h2>
          <p>{end?`${data.enabled?'Aktif hingga':'Berakhir pada'} ${dateWIB(end)}`:data.enabled?'Akses tanpa batas waktu.':'Bayar paket untuk mulai menggunakan inbox, domain, dan API.'}</p>
        </div>
        {updated?<a className="tm-primary" href="/admin">Buka dashboard <i className="bi bi-arrow-right" aria-hidden="true"/></a>:
          <span className={`tm-state ${data.enabled?'':'paused'}`}>{data.enabled?'Aktif':end?'Kedaluwarsa':'Belum aktif'}</span>}
      </section>
      {pending ? <section className={`tm-card ${styles.payment}`}>
        <div className={styles.details}><span className={styles.eyebrow}>{paymentMethods[pending.method]}</span><h2>Bayar tagihan</h2><p>{pending.package_name} · {pending.months} bulan</p>
          <dl className={styles.amounts}>
            <div><dt>Harga paket</dt><dd>{rupiah(pending.amount)}</dd></div>
            {pending.total>pending.amount && <div><dt>{manual?'Kode unik':'Biaya transaksi'}</dt><dd>+{rupiah(pending.total-pending.amount)}</dd></div>}
            <div><dt>Total pembayaran</dt><dd>{pending.total?rupiah(pending.total):'Menunggu QRIS'}</dd></div>
          </dl>
          <p className="small">Referensi: <b>{pending.ref}</b></p>
          {manual?<p>Pindai QRIS dan pastikan penerimanya <b>{pending.merchant_name}</b>. Bayar sesuai total hingga digit terakhir.</p>:<p>Pindai lewat aplikasi bank atau dompet digital. Status pembayaran diperiksa otomatis.</p>}
          <button className="tm-secondary" disabled={busy} onClick={()=>manual?submit('billing'):submit('check-payment',{ref:pending.ref})}>{manual?'Perbarui status':'Cek pembayaran'}</button>
        </div>
        {remaining>0 && (pending.qr_url || pending.pay_url) ? <div className={styles.scan}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {pending.qr_url?<img src={pending.qr_url} alt="QRIS untuk pembayaran Emailqu.ID" referrerPolicy="no-referrer"/>:<p>Buka halaman Tokopay untuk melihat kode QRIS.</p>}
          <p className="mb-2">Sisa waktu <b>{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</b></p>
          {manual && pending.qr_url && <a className="tm-secondary" href={pending.qr_url} download={`QRIS-${pending.ref}.png`}><i className="bi bi-download" aria-hidden="true"/> Unduh QRIS</a>}
          {pending.pay_url && <a className="tm-primary" href={pending.pay_url} target="_blank" rel="noreferrer">Buka di Tokopay <i className="bi bi-box-arrow-up-right"/></a>}
        </div>:<p>{remaining?'Menyiapkan QRIS…':'Waktu pembayaran habis. Jangan pindai kode ini.'}</p>}
        {manual && <div className={styles.confirm}>
          <div><h3>Sudah membayar?</h3><p>Kirim bukti lewat WhatsApp. Paket aktif setelah admin memeriksa dana masuk. Jika sudah bayar, jangan bayar lagi.</p></div>
          <Confirmation invoice={pending}/>
        </div>}
      </section>:(!data.enabled || end) && !updated && <form className={`tm-card ${styles.card}`} onSubmit={e=>{
        e.preventDefault();
        if (!selectedPackage || !data.available || busy) return;
        submit('checkout',{months,method:data.method,revision:selectedPackage.revision,phone:new FormData(e.currentTarget).get('phone')});
      }}>
        <h2>{data.enabled?'Perpanjang langganan':'Pilih durasi langganan'}</h2>
        <p>Semua durasi mencakup hingga 25 domain khusus, alias email, inbox dengan PIN, dan akses API. Anda menyediakan domain email sendiri.</p>
        <fieldset className={styles.options}><legend className="visually-hidden">Durasi paket</legend>{data.packages.map(p=><label key={p.months}>
          <input type="radio" name="duration" checked={months===p.months} onChange={()=>setMonths(p.months)}/>
          <span>{p.name} · {p.months} bulan<strong>{rupiah(p.amount)}</strong></span></label>)}</fieldset>
        <p>{data.enabled?'Durasi baru ditambahkan ke sisa masa aktif. ':''}Bayar satu kali, tanpa perpanjangan otomatis.</p>
        {!selectedPackage?<p role="status">Pilih paket yang tersedia untuk melanjutkan.</p>:data.available && data.method==='static'?<>
          <p><b>QRIS Statis:</b> harga paket ditambah kode unik Rp1–Rp999. Total akan ditampilkan sebelum bayar. Konfirmasi melalui WhatsApp setelah pembayaran.</p>
          <button className="tm-primary" disabled={busy}>{busy?'Membuat tagihan…':'Buat tagihan QRIS'}</button>
        </>:data.available?<><label htmlFor="phone" className="fw-bold mb-2">Nomor HP untuk Tokopay</label>
          <input className="form-control mb-3" id="phone" name="phone" type="tel" autoComplete="tel" pattern="(08|[+]?628)[0-9]{7,12}" placeholder="081234567890" required/>
          <button className="tm-primary" disabled={busy}>{busy?'Membuat tagihan…':`Buat QRIS · ${rupiah(selectedPackage.amount)}`}</button>
        </>:<div className="alert alert-warning mb-0">QRIS belum tersedia. Hubungi pengelola Emailqu.ID untuk aktivasi manual dan sebutkan website <b>{location.hostname}</b> serta paket <b>{selectedPackage.name} · {months} bulan</b>.</div>}
      </form>}
      <section className={`tm-card ${styles.card}`}><h2>Riwayat pembayaran</h2>
        {!data.invoices.length && <p>Belum ada tagihan.</p>}
        {data.invoices.map(row=><article key={row.ref} className={styles.row}>
          <div><b>{row.package_name} · {row.months} bulan · {rupiah(row.total??row.amount)}</b><small>{paymentMethods[row.method]} · {dateWIB(row.created_at)}</small><small>{row.ref}</small>
            {row.valid_until && <small>Masa aktif setelah transaksi: {dateWIB(row.valid_until)}</small>}</div>
          <span className={`tm-state ${row.state==='paid'?'':'paused'}`}>{states[row.state]}</span>
          {row.state==='expired' && (row.method==='static'?<Confirmation invoice={row}/>:<button className="tm-secondary" disabled={busy||!data.tokopay} onClick={()=>submit('check-payment',{ref:row.ref})}>Sudah bayar? Cek</button>)}
        </article>)}
      </section>
    </>}
  </div>;
}
