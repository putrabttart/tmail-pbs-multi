'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {dateWIB} from '@/lib/billing';

const purposeLabels = { both: 'Website dan email', web: 'Website saja', email: 'Email saja' };
const usageAdviceDelay=10*60*1000;
const stepLabels = {
  verify: 'Verifikasi kepemilikan',
  zone: 'Menyiapkan konfigurasi DNS',
  nameservers: 'Menunggu nameserver',
  tls: 'Menunggu HTTPS',
  routing: 'Menyiapkan perutean email',
  ready: 'Terhubung',
  removing: 'Sedang dilepas'
};

const stages = ['verify','zone','nameservers','tls','routing','ready'];
const stageHints = {
  verify: 'Di pengelola DNS saat ini, tambah satu record berikut. Simpan tanpa mengubah nameserver terlebih dahulu.',
  zone: 'Kepemilikan sudah dikonfirmasi. Emailqu.ID sedang menyiapkan nameserver untuk domain ini.',
  nameservers: 'Buka pengaturan Nameserver di tempat Anda membeli domain. Ganti seluruh nameserver lama dengan daftar berikut, lalu simpan. Pembaruan bisa memakan waktu hingga 48 jam.',
  tls: 'Nameserver sudah aktif. Emailqu.ID sedang memeriksa sertifikat HTTPS dan akses website.',
  routing: 'Emailqu.ID sedang memeriksa record MX dan perutean email. Tidak perlu menambahkan MX sendiri.'
};

function DnsValue({value}) {
  const [status,setStatus]=useState('');
  useEffect(()=>{
    if (!status) return;
    const timeout=setTimeout(()=>setStatus(''),2500);
    return ()=>clearTimeout(timeout);
  },[status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('Disalin');
    } catch {
      setStatus('Salin manual');
    }
  }
  return <div className="tm-dns-value">
    <code>{value}</code>
    <button type="button" onClick={copy} aria-label={`Salin ${value}`}>
      <i aria-hidden="true" className={`bi bi-${status==='Disalin'?'check-lg':'copy'}`}/>
      <span role="status">{status || 'Salin'}</span>
    </button>
  </div>;
}

function DnsInstructions({domain}) {
  const txt=domain.step==='verify';
  const servers=domain.nameservers || [];
  if (!txt && (domain.step!=='nameservers' || !servers.length)) return null;
  return <>
    <table className={`tm-dns-table${txt?' tm-dns-txt':''}`}>
      <caption>{txt?'Record DNS untuk verifikasi':'Nameserver pengganti'}</caption>
      {txt ? <>
        <thead><tr><th scope="col">Tipe</th><th scope="col">Nama / Host</th><th scope="col">Nilai / Konten</th><th scope="col">TTL</th></tr></thead>
        <tbody><tr>
          <td data-label="Tipe"><strong>TXT</strong></td>
          <td data-label="Nama / Host"><DnsValue value="_tmail"/></td>
          <td data-label="Nilai / Konten"><DnsValue value={`tmail=${domain.verification}`}/></td>
          <td data-label="TTL">Otomatis</td>
        </tr></tbody>
      </> : <tbody>{servers.map((server,index)=><tr key={server}>
        <th scope="row">Nameserver {index+1}</th><td><DnsValue value={server}/></td>
      </tr>)}</tbody>}
    </table>
    <small className="d-block text-muted mt-2">{txt?<>Jika kolom nama meminta alamat lengkap, gunakan <code>_tmail.{domain.name}</code>. Pilih TTL bawaan penyedia DNS.</>:'Masukkan satu alamat per kolom nameserver, bukan sebagai record NS di editor DNS.'}</small>
  </>;
}

function DomainProgress({domain}) {
  const steps=stages.filter(step=>!(step==='tls' && domain.purpose==='email') && !(step==='routing' && domain.purpose==='web'));
  const current=steps.indexOf(domain.step);
  if (current<0) return null;
  return <div className="tm-dns-progress">
    <div className="d-flex justify-content-between gap-2 align-items-center" role="status">
      <strong>{stepLabels[domain.step]}</strong>
      <small>Tahap {current+1} dari {steps.length}</small>
    </div>
    <ol aria-label="Tahapan verifikasi domain">
      {steps.map((step,index)=><li key={step} aria-current={index===current?'step':undefined} className={index<current?'done':''}>
        <i aria-hidden="true" className={`bi bi-${index<current?'check-circle-fill':index===current?'record-circle':'circle'}`}/>{stepLabels[step]}
      </li>)}
    </ol>
    <p className="mb-0">{stageHints[domain.step]}</p>
    <DnsInstructions domain={domain}/>
  </div>;
}

function DomainUsage({domain,now,onAliases}) {
  const recommendedAt=Date.parse(domain.ready_at)+usageAdviceDelay;
  return <div className="tm-dns-progress mt-3">
    <strong><i className="bi bi-check-circle me-2" aria-hidden="true"/>Verifikasi selesai</strong>
    {recommendedAt>now && <p className="mt-2">Agar pembaruan DNS sempat tersebar, <b>gunakan domain ini setelah 10 menit dari verifikasi berhasil</b>. Disarankan mulai <b>{dateWIB(Math.ceil(recommendedAt/60000)*60000)}</b>.</p>}
    <ul className="ps-3 mt-2 mb-3">
      {domain.web_ready && <li>Buka alamat HTTPS domain ini dan pastikan halaman inbox website Anda tampil.</li>}
      {domain.purpose!=='web' && <li>{domain.active?'Buat alias dengan domain ini di menu Alias, lalu kirim email uji dari alamat lain dan periksa inbox alias.':'Aktifkan email terlebih dahulu untuk membuat alias dan menerima email di domain ini.'}</li>}
    </ul>
    <div className="d-flex flex-wrap gap-2">
      {domain.web_ready && <a className="btn btn-outline-primary" href={`https://${domain.name}`} target="_blank" rel="noreferrer">Buka website <i className="bi bi-arrow-up-right" aria-hidden="true"/></a>}
      {domain.active && domain.purpose!=='web' && <button type="button" className="btn btn-outline-primary" onClick={onAliases}>Buat alias</button>}
    </div>
  </div>;
}

const checkInterval=30000;
function canCheck(domain) {
  return domain.step!=='ready' && domain.step!=='removing';
}

export default function AdminDomainsSection({ domains, newDomain, setNewDomain, onAddDomain, onCheck, refreshDomains, onToggleDomain, onRemoveDomain, onAliases, loading }) {
  const [purpose, setPurpose] = useState('both');
  const [dedicated, setDedicated] = useState(false);

  const [working,setWorking]=useState('');
  const [notice,setNotice]=useState('');
  const [nextCheck,setNextCheck]=useState(()=>Date.now()+checkInterval);
  const [now,setNow]=useState(Date.now);
  const lock=useRef(false);
  const pending=domains.filter(canCheck).sort((a,b)=>Date.parse(a.checked_at||a.created_at)-Date.parse(b.checked_at||b.created_at));
  const next=pending.find(domain=>domain.auto_check!==false);
  const watching=domains.some(domain=>domain.step!=='ready');
  const showAdvice=domains.some(domain=>domain.step==='ready' && Date.parse(domain.ready_at)+usageAdviceDelay>now);

  useEffect(()=>{
    if (!showAdvice) return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[showAdvice]);

  const run=useCallback(async (name,action)=>{
    if (lock.current) return;
    lock.current=true;
    setWorking(name);
    setNotice('');
    try { await action(); }
    catch (error) { setNotice(error.message); }
    finally {
      lock.current=false;
      setWorking('');
      setNow(Date.now());
      setNextCheck(Date.now()+checkInterval);
    }
  },[]);

  const check=useCallback(name=>run(name || 'refresh',async()=>{
    let failure;
    try { if (name) await onCheck(name); }
    catch (error) { failure=error; }
    const updated=await refreshDomains();
    if (failure && !updated.find(domain=>domain.name===name)?.last_error) throw failure;
  }),[onCheck,refreshDomains,run]);

  useEffect(()=>{
    if (!watching || working || loading) return;
    const tick=()=>{
      if (document.hidden || lock.current) return;
      setNow(Date.now());
      if (Date.now()>=nextCheck) check(next?.name);
    };
    const timer=setInterval(tick,1000);
    document.addEventListener('visibilitychange',tick);
    return ()=>{
      clearInterval(timer);
      document.removeEventListener('visibilitychange',tick);
    };
  },[watching,working,loading,nextCheck,next,check]);

  function submit(event) {
    event.preventDefault();
    run('add',()=>onAddDomain(purpose, dedicated));
  }

  return (
    <div className="admin-section-stack">
      <section className="admin-panel">
        <h2 className="h5 fw-bold">Hubungkan domain</h2>
        <p className="text-muted">Gunakan domain kosong khusus layanan ini. Penggantian nameserver memutus DNS lama, termasuk situs dan email yang ada. Setelah domain terhubung, tunggu 10 menit sebelum mulai menggunakannya.</p>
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
          <div><button disabled={loading || !!working || !dedicated} className="btn btn-primary">{working==='add'?'Menambahkan…':'Tambah domain'}</button></div>
        </form>
      </section>
      <section className="admin-panel">
        <h2 className="h5 fw-bold">Domain saya</h2>
        {watching && <div className="tm-dns-sync">
          <i aria-hidden="true" className={`bi bi-arrow-repeat${working?' tm-spin':''}`}/>
          {working?'Memperbarui status…':`${next?'Pemeriksaan otomatis':'Pembaruan status'} dalam ${Math.max(0,Math.ceil((nextCheck-now)/1000))} detik${pending.length>1 && next?` · ${next.name}`:''}`}
        </div>}
        {notice && <div className="alert alert-warning mt-3" role="alert">{notice}</div>}
        {!domains.length && <p className="tm-empty mb-0">Belum ada domain yang ditambahkan.</p>}
        {domains.map(domain => (
          <article className="border-top mt-3 pt-3 text-break" key={domain.name}>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <h3 className="h6 fw-bold mb-0">{domain.name}</h3>
              <span className={`tm-state${domain.step === 'ready' ? '' : ' paused'}`}>{stepLabels[domain.step] || domain.step}</span>
            </div>
            <p className="text-muted mb-2">{purposeLabels[domain.purpose]}{domain.step === 'ready' && domain.purpose !== 'web' && (domain.active ? ' · Email aktif' : ' · Email nonaktif')}</p>
              {canCheck(domain) && <DomainProgress domain={domain}/>}
              {domain.step==='verify' && domain.checked_at && (!domain.last_error || domain.last_error.startsWith('TXT belum ditemukan')) && <p className="text-muted">TXT belum terbaca. Jika sudah disimpan, tunggu pembaruan DNS tanpa mengubah record lagi.</p>}
            {domain.step==='ready' && <DomainUsage domain={domain} now={now} onAliases={onAliases}/>}
              {domain.last_error && !domain.last_error.startsWith('TXT belum ditemukan') && <p role="alert" className="alert alert-warning">{domain.last_error} {domain.auto_check===false && canCheck(domain) && 'Pemeriksaan otomatis dijeda. Setelah memperbaiki konfigurasi, pilih Periksa DNS.'}</p>}
            {canCheck(domain) && <div className="tm-dns-time" role="status">
              {working===domain.name ? <><i className="bi bi-arrow-repeat tm-spin" aria-hidden="true"/> Memeriksa DNS dan konfigurasi domain…</> : domain.checked_at ? <>Terakhir diperiksa: <time dateTime={domain.checked_at}>{new Date(domain.checked_at).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'medium'})}</time></> : 'Menunggu pemeriksaan pertama'}
            </div>}
            <div className="d-flex flex-wrap gap-2 mt-3">
              {canCheck(domain) && <button className="btn btn-primary" disabled={loading || !!working} onClick={() => check(domain.name)}>{working===domain.name?'Memeriksa…':'Periksa DNS'}</button>}
              {domain.step === 'ready' && domain.purpose !== 'web' && <button className="btn btn-outline-primary" disabled={!!working} onClick={() => run(domain.name,()=>onToggleDomain(domain.name, !domain.active))}>{domain.active ? 'Nonaktifkan' : 'Aktifkan'} email</button>}
              <button className="btn btn-outline-danger" disabled={!!working} onClick={() => run('remove',()=>onRemoveDomain(domain.name))}>{domain.step==='removing'?'Coba lepas lagi':'Lepas domain'}</button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
