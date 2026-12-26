'use client';
import { useEffect,useRef,useState } from 'react';

export default function Exchange({login}) {
  const started=useRef(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    if (started.current) return;
    started.current=true;
    const ticket=location.hash.slice(1);
    if (!ticket) return location.replace(login);
    history.replaceState(null,'','/admin/login'+location.search);
    fetch('/api/platform/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})
      .then(async response=>{
        if (!response.ok) throw new Error((await response.json()).error);
        location.replace('/admin'+location.search);
      }).catch(e=>setError(e.message));
  },[login]);
  return <main className="tm-loading">
    {error ? <div className="tm-card tm-blank">
      <i className="bi bi-shield-exclamation" aria-hidden="true" />
      <h1>Sesi tidak dapat dibuka</h1>
      <p role="alert">{error}</p>
      <a className="tm-primary" href={login}>Masuk ulang</a>
    </div> : <p className="mb-0" role="status">Memeriksa sesi…</p>}
  </main>;
}
