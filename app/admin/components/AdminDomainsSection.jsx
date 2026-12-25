'use client';
import { useState } from 'react';

const purposeLabels = { both: 'Website dan email', web: 'Website saja', email: 'Email saja' };
const stepLabels = {
  verify: 'Verifikasi kepemilikan',
  zone: 'Menyiapkan konfigurasi DNS',
  nameservers: 'Menunggu nameserver',
  tls: 'Menunggu HTTPS',
  routing: 'Menyiapkan perutean email',
  ready: 'Terhubung',
  removing: 'Sedang dilepas'
};

export default function AdminDomainsSection({ domains, newDomain, setNewDomain, onAddDomain, onCheck, onToggleDomain, onRemoveDomain, loading }) {
  const [purpose, setPurpose] = useState('both');
  const [dedicated, setDedicated] = useState(false);

  function submit(event) {
    event.preventDefault();
    onAddDomain(purpose, dedicated);
  }

  return (
    <div className="admin-section-stack">
      <section className="admin-panel">
        <h2 className="h5 fw-bold">Hubungkan domain</h2>
        <p className="text-muted">Gunakan domain kosong khusus layanan ini. Penggantian nameserver memutus DNS lama, termasuk situs dan email yang ada.</p>
        <form className="d-grid gap-3" onSubmit={submit}>
          <div className="row g-3">
            <label className="col-md-7 fw-semibold">
              Nama domain
              <input className="form-control mt-1" value={newDomain} onChange={event => setNewDomain(event.target.value)} placeholder="contoh.id" required />
            </label>
            <label className="col-md-5 fw-semibold">
              Penggunaan
              <select className="form-select mt-1" value={purpose} onChange={event => setPurpose(event.target.value)}>
                {Object.entries(purposeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <label className="form-check">
            <input className="form-check-input" type="checkbox" checked={dedicated} onChange={event => setDedicated(event.target.checked)} required />
            {' '}Saya pemilik domain ini dan menyetujui pengalihan DNS.
          </label>
          <div><button disabled={loading || !dedicated} className="btn btn-primary">Tambah domain</button></div>
        </form>
      </section>
      <section className="admin-panel">
        <h2 className="h5 fw-bold">Domain saya</h2>
        {!domains.length && <p className="tm-empty mb-0">Belum ada domain yang ditambahkan.</p>}
        {domains.map(domain => (
          <article className="border-top mt-3 pt-3 text-break" key={domain.name}>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <h3 className="h6 fw-bold mb-0">{domain.name}</h3>
              <span className={`tm-state${domain.step === 'ready' ? '' : ' paused'}`}>{stepLabels[domain.step] || domain.step}</span>
            </div>
            <p className="text-muted mb-2">{purposeLabels[domain.purpose]}{domain.step === 'ready' && domain.purpose !== 'web' && (domain.active ? ' · Email aktif' : ' · Email nonaktif')}</p>
            {!domain.verified_at && <p>Tambahkan TXT <code>_tmail</code> dengan nilai <code>tmail={domain.verification}</code> di penyedia DNS saat ini, lalu periksa DNS.</p>}
            {domain.nameservers && domain.step === 'nameservers' && <p>Di registrar, ganti nameserver menjadi <code>{domain.nameservers.join(' · ')}</code>. Tunggu propagasi lalu periksa lagi.</p>}
            {domain.web_ready && <p><a href={`https://${domain.name}`}>Buka website</a></p>}
            {domain.last_error && <p className="text-danger">{domain.last_error}</p>}
            <div className="d-flex flex-wrap gap-2">
              {domain.step !== 'ready' && <button className="btn btn-primary" disabled={loading} onClick={() => onCheck(domain.name)}>Periksa DNS</button>}
              {domain.step === 'ready' && domain.purpose !== 'web' && <button className="btn btn-outline-primary" onClick={() => onToggleDomain(domain.name, !domain.active)}>{domain.active ? 'Nonaktifkan' : 'Aktifkan'} email</button>}
              <button className="btn btn-outline-danger" onClick={() => onRemoveDomain(domain.name)}>Lepas domain</button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
