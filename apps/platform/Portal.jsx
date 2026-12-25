'use client';
import { useState,useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';

export default function Portal({domain,consoleMode=false,signup=false}) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [sites,setSites]=useState(null);
  const [events,setEvents]=useState([]);
  const [page,setPage]=useState(0);
  const [session,setSession]=useState(null);
  const [query,setQuery]=useState('');

  async function request(action,token,body) {
    const response=await fetch('/api/platform/'+action,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const payload=await response.json();
    if (!response.ok) throw new Error(payload.error);
    return payload;
  }
  async function load(token,index=0) {
    const data=await request(`sites?page=${index}`,token);
    setSites(data.sites); setEvents(data.events); setPage(index);
  }
  async function perform(fn) {
    setBusy(true); setError('');
    try { await fn(); } catch(e) { setError(e.message); } finally { setBusy(false); }
  }
  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>{
      if (!data.session) return;
      setSession(data.session);
      if (consoleMode) perform(()=>load(data.session.access_token));
    });
  },[consoleMode]);
  async function submit(event) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const slug=form.get('slug');
    await perform(async()=>{
      let auth=session;
      if (!auth) {
        const credentials={email:form.get('email'),password:form.get('password')};
        const {data,error}=signup?await supabase.auth.signUp({...credentials,options:{data:{slug}}}):await supabase.auth.signInWithPassword(credentials);
        if (error) throw error;
        if (!data.session) throw new Error('Periksa email untuk konfirmasi, lalu masuk kembali.');
        auth=data.session; setSession(auth);
      }
      if (consoleMode) return load(auth.access_token);
      const {url}=await request('open',auth.access_token,{slug:slug||auth.user.user_metadata.slug});
      window.location.assign(url);
    });
  }
  async function change(site,status,plan) {
    if (!window.confirm(`${site.slug}: ${status}, paket ${plan}?`)) return;
    await perform(async()=>{
      const {data}=await supabase.auth.getSession();
      await request('manage',data.session.access_token,{id:site.id,status,plan});
      await load(data.session.access_token,page);
    });
  }
  const visible=sites?.filter(site=>`${site.slug} ${site.email} ${site.domains.map(d=>d.name).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  return <main style={{minHeight:'100vh',background:'#eef4fc',padding:'6vh 16px'}}>
    <div className="mx-auto" style={{maxWidth:sites?1120:510}}>
      <div className="d-flex justify-content-between mb-4 align-items-center"><strong className="text-primary fs-4">✉ TMail</strong>{session && <button className="btn btn-outline-secondary" onClick={async()=>{await supabase.auth.signOut();location.reload();}}>Keluar</button>}</div>
      <section className="bg-white p-4 rounded-4 shadow-sm">
        <h1 className="h3 fw-bold">{consoleMode?'Super admin':signup?'Buat website email':'Masuk ke dashboard'}</h1>
        {error && <div className="alert alert-warning" role="alert">{error}</div>}
        {sites ? <>
          <p>Kelola website, akses pelanggan dan paket. Isi inbox tetap privat.</p>
          <input className="form-control mb-3" placeholder="Cari website, email atau domain di halaman ini" value={query} onChange={e=>setQuery(e.target.value)}/>
          <div className="table-responsive"><table className="table align-middle"><thead><tr><th>Website / pemilik</th><th>Domain</th><th>Aktivitas</th><th>Paket</th><th>Status</th></tr></thead>
          <tbody>{visible.map(site=><tr key={site.id}><td><a href={site.url}>{site.slug}.{domain}</a><br/>{site.email}</td>
          <td>{site.domains.map(d=><div key={d.name}>{d.name} · {d.step} {d.last_error}</div>)}</td><td>{site.aliases} alias · {site.messages} pesan</td>
          <td><select className="form-select" value={site.plan} disabled={busy} onChange={e=>change(site,site.status,e.target.value)}><option value="free">Free</option><option value="pro">Pro</option></select></td>
          <td><button disabled={busy} className="btn btn-outline-primary" onClick={()=>change(site,site.status==='active'?'suspended':'active',site.plan)}>{site.status==='active'?'Tangguhkan':'Aktifkan'}</button></td></tr>)}</tbody></table></div>
          {!visible.length && <p>Belum ada website yang cocok.</p>}
          <button className="btn" disabled={!page||busy} onClick={()=>perform(()=>load(session.access_token,page-1))}>Sebelumnya</button> {page+1} <button className="btn" disabled={busy||sites.length<50} onClick={()=>perform(()=>load(session.access_token,page+1))}>Berikutnya</button>
          <h2 className="h5 mt-4">Riwayat platform</h2>{events.map(e=><p className="small" key={e.id}>{new Date(e.created_at).toLocaleString('id-ID')} · {e.tenant_id} · {e.action} · {JSON.stringify(e.detail)}</p>)}
        </> : <form className="d-grid gap-3" onSubmit={submit}>
          <p className="text-muted mb-0">{session?session.user.email:consoleMode?'Masuk dengan akun pengelola platform.':'Satu akun, satu website. Gratis tanpa kartu. Tambahkan domain Anda setelah masuk.'}</p>
          {!session && <><label>Email<input name="email" type="email" className="form-control" required/></label><label>Kata sandi<input name="password" type="password" minLength={signup?10:1} className="form-control" required/></label></>}
          {!consoleMode && (signup||session) && <label>Subdomain {session?'(kosongkan jika sudah punya)':''}<div className="input-group"><input className="form-control" name="slug" defaultValue={session?.user.user_metadata.slug||''} pattern="[a-z][a-z0-9\-]{1,28}[a-z0-9]" placeholder="toko" required={signup}/><span className="input-group-text">.{domain}</span></div><small>3–30 karakter, huruf kecil, angka dan tanda hubung.</small></label>}
          <button disabled={busy} className="btn btn-primary">{busy?'Memproses…':signup?'Daftar dan buat website':'Buka dashboard'}</button>
          {!consoleMode && <a href={signup?'/login':'/register'}>{signup?'Sudah terdaftar? Masuk':'Belum punya akun? Daftar'}</a>}
        </form>}
      </section>
    </div>
  </main>;
}
