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
    history.replaceState(null,'','/admin/login');
    fetch('/api/platform/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})
      .then(async response=>{
        if (!response.ok) throw new Error((await response.json()).error);
        location.replace('/admin');
      }).catch(e=>setError(e.message));
  },[login]);
  return <main className="container py-5">{error||'Memeriksa sesi…'} <a href={login}>Masuk ulang</a></main>;
}
