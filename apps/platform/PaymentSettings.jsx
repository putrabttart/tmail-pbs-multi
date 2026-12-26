import {useState} from 'react';
import {dateWIB,rupiah} from '@/lib/billing';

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
  return <form className="border-bottom pb-4 mb-4" onSubmit={submit}>
    <h2 className="h5 fw-bold">Metode pembayaran</h2>
    <p>Saat ini: <b>{settings.method==='static'?'QRIS Statis':'QRIS Tokopay'}</b> · {settings.available?'Dikonfigurasi':'Belum dikonfigurasi'}</p>
    <fieldset disabled={busy}>
      <div className="d-flex flex-wrap gap-3 mb-3">{[['static','QRIS Statis'],['tokopay','QRIS Tokopay']].map(([key,label])=><label key={key}>
        <input type="radio" name="method" checked={method===key} onChange={()=>{setMethod(key);setMessage('');}}/> {label}</label>)}</div>
      {method==='static'?<>
        <p>Tambahkan kode unik Rp1–Rp999. Pelanggan menghubungi 082340915319 lewat WhatsApp. Periksa mutasi QRIS sebelum aktivasi.</p>
        <label className="fw-bold" htmlFor="qris">String QRIS statis</label>
        <textarea id="qris" name="qris" className="form-control my-2" rows={3} maxLength={1200} required={!settings.merchant} autoComplete="off" spellCheck={false} placeholder={settings.merchant?`Tersimpan: ${settings.merchant}. Kosongkan jika tidak diganti.`:'000201010211…6304XXXX'}/>
        {settings.merchant && <p>Penerima QRIS tersimpan: <b>{settings.merchant}</b></p>}
        <small className="d-block mb-3">Cocokkan penerima di aplikasi bank sebelum membagikan QRIS. Perubahan hanya berlaku untuk tagihan baru.</small>
      </>:<p>Tokopay {payments.available?'sudah dikonfigurasi. Aktivasi otomatis setelah pembayaran terverifikasi.':'belum dikonfigurasi.'} QRIS statis tetap tersimpan.</p>}
      <button className="tm-primary" disabled={method==='tokopay'&&!payments.available}>Simpan metode</button>
    </fieldset>
    {message && <p className="mt-2 mb-0" role="status">{message}</p>}
  </form>;
}

export function Approve({row,busy,approve}) {
  const [open,setOpen]=useState(false);
  if (!open) return <button className="tm-secondary" disabled={busy} onClick={()=>setOpen(true)}>Verifikasi pembayaran</button>;
  return <form className="border rounded-3 p-3 w-100" onSubmit={e=>{
    e.preventDefault();
    const total=Number(new FormData(e.currentTarget).get('total'));
    if (window.confirm(`Dana ${rupiah(total)} sudah masuk untuk ${row.tenants.slug}, ${row.package_name} (${row.months} bulan)? Masa aktif akan ditambahkan sekarang.`)) approve({ref:row.ref,total});
  }}>
    <p>Cocokkan mutasi masuk ke <b>{row.merchant_name}</b> dengan tagihan {dateWIB(row.created_at)}. Jangan hanya mengandalkan tangkapan layar.{row.state==='expired'?' Tagihan kedaluwarsa: periksa juga waktu pembayaran dan pastikan dana belum dipakai untuk tagihan lain.':''}</p>
    <label>Nominal yang diterima (Rp)<input className="form-control my-2" name="total" required inputMode="numeric" pattern="[0-9]+" placeholder="Tanpa titik"/></label>
    <div className="d-flex flex-wrap gap-2"><button className="tm-primary" disabled={busy}>Tandai lunas & aktifkan</button><button type="button" className="tm-secondary" disabled={busy} onClick={()=>setOpen(false)}>Batal</button></div>
  </form>;
}
