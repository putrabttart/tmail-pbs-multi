import {useState} from 'react';
import {dateWIB,rupiah,paymentMethods} from '@/lib/billing';

export default function PaymentSettings({payments,busy,save}) {
  const {settings}=payments;
  const [method,setMethod]=useState(settings.method);
  const [message,setMessage]=useState('');
  async function submit(e) {
    e.preventDefault();
    const form=e.currentTarget;
    const values=new FormData(form);
    setMessage('');
    if (await save({method,revision:settings.revision,qris:values.get('qris')?.trim()||''})) {
      form.reset();
      setMessage('Metode pembayaran disimpan. Tagihan lama tetap menggunakan metode semula.');
    }
  }
  return <form className="tm-card p-3 p-md-4" onSubmit={submit}>
    <h2 className="h5 fw-bold">Metode pembayaran</h2>
    <p>Untuk tagihan baru: <b>{paymentMethods[settings.method]}</b> · {settings.available?'Dikonfigurasi':'Belum dikonfigurasi'}</p>
    <fieldset disabled={busy}>
      <div className="tm-pay-methods mb-3">{Object.entries(paymentMethods).map(([key,label])=><label key={key}>
        <input type="radio" name="method" checked={method===key} onChange={()=>{setMethod(key);setMessage('');}}/>
        <span><strong>{label}</strong><small className="d-block text-muted">{key==='static'?'Konfirmasi WhatsApp · verifikasi admin':'Verifikasi transaksi otomatis via Tokopay'}</small></span></label>)}</div>
      {method==='static'?<>
        <p>Sistem menambahkan kode unik Rp1–Rp999. Konfirmasi dikirim pelanggan ke WhatsApp 082340915319.</p>
        <label className="fw-bold" htmlFor="qris">String QRIS statis</label>
        <textarea id="qris" name="qris" className="form-control my-2" rows={3} maxLength={1200} required={!settings.merchant} autoComplete="off" spellCheck={false} placeholder={settings.merchant?`Tersimpan: ${settings.merchant}. Kosongkan jika tidak diganti.`:'000201010211…6304XXXX'}/>
        {settings.merchant && <p>Penerima QRIS tersimpan: <b>{settings.merchant}</b></p>}
        <small className="d-block mb-3">Cocokkan penerima di aplikasi bank sebelum membagikan QRIS. Perubahan hanya berlaku untuk tagihan baru.</small>
      </>:<p>Tokopay {payments.available?'sudah dikonfigurasi. Aktivasi otomatis setelah pembayaran terverifikasi.':'belum dikonfigurasi.'} QRIS statis tetap tersimpan.</p>}
      <button className="tm-primary" disabled={method==='tokopay'&&!payments.available}>Simpan metode</button>
    </fieldset>
    {message && <p className="mt-2 mb-0" role="status">{message}</p>}
    <p className="small text-muted mt-3 mb-0">Notifikasi email: {payments.email?'dikonfigurasi':'belum dikonfigurasi'}.</p>
  </form>;
}

export function Approve({row,busy,approve}) {
  const [open,setOpen]=useState(false);
  const [total,setTotal]=useState('');
  if (!open) return <button className="tm-secondary" disabled={busy} onClick={()=>setOpen(true)}>Verifikasi pembayaran</button>;
  return <form className="border rounded-3 p-3 mt-2" onSubmit={e=>{
    e.preventDefault();
    if (busy || Number(total)!==row.total) return;
    const reference=new FormData(e.currentTarget).get('reference').trim();
    approve({ref:row.ref,total:Number(total),reference});
  }}>
    <h4 className="h6 fw-bold">Verifikasi mutasi QRIS</h4>
    <p>Periksa dana masuk sebesar <b>{rupiah(row.total)}</b> ke <b>{row.merchant_name}</b> untuk tagihan yang terbit pada {dateWIB(row.created_at)}.</p>
    {row.state==='expired' && <p className="small">Tagihan kedaluwarsa. Cocokkan waktu transaksi dan pastikan dana ini untuk tagihan tersebut.</p>}
    <fieldset disabled={busy} className="d-grid gap-3">
      <label>Nominal diterima (Rp)<input className="form-control mt-1" required inputMode="numeric" pattern="[0-9]+" maxLength={8} placeholder="Tanpa titik" value={total} onChange={e=>setTotal(e.target.value)}/></label>
      {total && Number(total)!==row.total && <p className="mb-0 text-danger" role="status">Nominal belum cocok dengan total tagihan.</p>}
      <label>Nomor transaksi di mutasi QRIS<input className="form-control mt-1" name="reference" required minLength={6} maxLength={80} autoComplete="off" placeholder="Salin dari aplikasi merchant"/><small className="d-block text-muted">Satu nomor transaksi hanya bisa digunakan untuk satu tagihan.</small></label>
      <label><input type="checkbox" className="form-check-input me-2" required/>Saya sudah melihat dana masuk dan akan menambahkan {row.months} bulan ke langganan {row.tenants.slug}.</label>
      <div className="d-flex flex-wrap gap-2"><button className="tm-primary" disabled={busy||Number(total)!==row.total}>Tandai lunas & aktifkan</button><button type="button" className="tm-secondary" onClick={()=>{setOpen(false);setTotal('');}}>Batal</button></div>
    </fieldset>
  </form>;
}
