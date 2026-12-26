import { useState } from 'react';
import { rupiah } from '@/lib/billing';

const blank={name:'',months:'',amount:'',active:true,revision:0};

export default function Packages({offers,busy,save}) {
  const [draft,setDraft]=useState(null);
  const [notice,setNotice]=useState('');
  const count=offers.filter(p=>p.active).length;
  const lastActive=draft?.active && count===1 && offers.some(p=>p.active && p.months===draft.months);
  function edit(item) {
    setNotice('');
    setDraft(item);
  }
  async function submit(event) {
    event.preventDefault();
    const item={...draft,months:Number(draft.months),amount:Number(draft.amount),name:draft.name.trim()};
    if (!item.name) return setNotice('Nama paket wajib diisi.');
    if (!item.revision && offers.some(p=>p.months===item.months)) return setNotice('Durasi sudah ada. Gunakan tombol Edit pada paket tersebut.');
    setNotice('');
    if (await save(item)) {
      setDraft(null);
      setNotice(`Paket ${item.name} berhasil disimpan.`);
    }
  }
  return <section className="tm-card p-3 p-md-4" aria-busy={busy}>
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h2 className="h5 fw-bold mb-0">Paket Pro <span className="badge text-bg-light">{count} aktif</span></h2>
      {!draft && <button className="tm-primary" disabled={busy} onClick={()=>edit(blank)}><i className="bi bi-plus-lg"/>Tambah paket</button>}
    </div>
    <p>Harga berlaku untuk seluruh durasi. Perubahan hanya berlaku untuk tagihan baru. Pelanggan yang sudah berlangganan tetap memiliki sisa masa aktifnya.</p>
    {notice && <div role="status" className="alert alert-info">{notice}</div>}
    {draft && <form onSubmit={submit} className="border rounded-3 p-3 mb-3" style={{background:'var(--mint)'}}>
      <h3 className="h6 fw-bold">{draft.revision?'Edit paket':'Tambah paket'}</h3>
      <fieldset disabled={busy} className="row g-3">
        <label className="col-md-5">Nama paket
          <input className="form-control mt-1" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} placeholder="Contoh: Tahunan" required maxLength={48}/></label>
        <label className="col-md-3">Durasi (bulan)
          <input className="form-control mt-1" type="number" min="1" max="36" required disabled={!!draft.revision} value={draft.months} onChange={e=>setDraft({...draft,months:e.target.value})}/></label>
        <label className="col-md-4">Harga total (Rp)
          <input className="form-control mt-1" type="number" min="1000" max="10000000" required value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
        <div className="col-12"><label className="d-flex gap-2 align-items-center"><input className="form-check-input m-0" type="checkbox" checked={draft.active} disabled={lastActive} onChange={e=>setDraft({...draft,active:e.target.checked})}/>Tampilkan untuk pelanggan</label>
          <small>{lastActive?'Minimal satu paket harus aktif.':'Untuk mengganti durasi, buat paket baru dan nonaktifkan paket lama.'}</small></div>
        <div className="col-12 d-flex flex-wrap align-items-center gap-2">
          <button className="tm-primary">{busy?'Menyimpan…':'Simpan paket'}</button>
          <button type="button" className="tm-secondary" onClick={()=>edit(null)}>Batal</button>
          {draft.amount && draft.months && <strong className="ms-md-auto">{rupiah(draft.amount)} / {draft.months} bulan</strong>}
        </div>
      </fieldset>
    </form>}
    {offers.map(p=><article key={p.months} className="d-flex flex-wrap gap-3 align-items-center border-top py-3">
      <div className="flex-grow-1 text-break" style={{flexBasis:180}}><strong>{p.name}</strong><div>{p.months} bulan</div></div>
      <strong style={{minWidth:120}}>{rupiah(p.amount)}</strong>
      <span className={'tm-state '+(p.active?'':'paused')}>{p.active?'Aktif':'Nonaktif'}</span>
      <button className="tm-secondary" disabled={busy||!!draft} aria-label={`Edit ${p.name}`} onClick={()=>edit(p)}><i className="bi bi-pencil"/>Edit</button>
    </article>)}
  </section>;
}
