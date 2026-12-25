'use client';
import { useState } from 'react';

export default function AdminDomainsSection({domains,newDomain,setNewDomain,onAddDomain,onCheck,onToggleDomain,onRemoveDomain,loading}) {
  const [purpose,setPurpose]=useState('both');
  const [dedicated,setDedicated]=useState(false);
  return <div className="admin-panel">
    <h4>Domain saya</h4>
    <p>Gunakan domain kosong khusus layanan ini. Penggantian nameserver memutus DNS lama, termasuk situs dan email yang ada.</p>
    <form className="d-grid gap-3" onSubmit={e=>{e.preventDefault();onAddDomain(purpose,dedicated);}}>
      <div className="input-group"><input className="form-control" value={newDomain} onChange={e=>setNewDomain(e.target.value)} placeholder="contoh.id" required/>
      <select className="form-select" value={purpose} onChange={e=>setPurpose(e.target.value)}><option value="both">Website dan email</option><option value="web">Website saja</option><option value="email">Email saja</option></select></div>
      <label><input type="checkbox" checked={dedicated} onChange={e=>setDedicated(e.target.checked)} required/> Saya pemilik domain khusus ini dan menyetujui pengalihan DNS.</label>
      <button disabled={loading||!dedicated} className="btn btn-primary">Tambah domain</button>
    </form>
    {domains.map(d=><section className="border-top mt-4 pt-3 text-break" key={d.name}>
      <strong>{d.name}</strong> · {d.purpose} · {d.step}
      {!d.verified_at && <p>Di penyedia DNS sekarang tambahkan TXT <code>_tmail</code> dengan nilai <code>tmail={d.verification}</code>. Lalu periksa DNS.</p>}
      {d.nameservers && <p>Di registrar, ganti nameserver menjadi <code>{d.nameservers.join(' · ')}</code>. Tunggu propagasi lalu periksa lagi.</p>}
      {d.web_ready && <p><a href={'https://'+d.name}>Website aktif</a></p>}
      {d.last_error && <p className="text-danger">{d.last_error}</p>}
      <div className="d-flex gap-2 flex-wrap">
        {d.step!=='ready' && <button className="btn btn-primary" disabled={loading} onClick={()=>onCheck(d.name)}>Periksa DNS / lanjutkan</button>}
        {d.step==='ready' && d.purpose!=='web' && <button className="btn btn-outline-primary" onClick={()=>onToggleDomain(d.name,!d.active)}>{d.active?'Nonaktifkan':'Aktifkan'} email</button>}
        <button className="btn btn-outline-danger" onClick={()=>onRemoveDomain(d.name)}>Lepas domain</button>
      </div>
    </section>)}
  </div>;
}
