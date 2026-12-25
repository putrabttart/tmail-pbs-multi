'use client';
import { useState,useEffect } from 'react';
import Auth from './Auth';
import Console from './Console';
import { supabase } from '@/lib/supabaseClient';

export default function Portal({domain,consoleMode=false,signup=false}) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [sites,setSites]=useState(null);
  const [events,setEvents]=useState([]);
  const [page,setPage]=useState(0);
  const [session,setSession]=useState(null);
  async function request(action,token,body) {
    const response=await fetch('/api/platform/'+action,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const payload=await response.json().catch(()=>null);
    if (!response.ok || !payload) throw new Error(payload?.error || 'Layanan tidak dapat dihubungi. Coba lagi.');
    return payload;
  }
  async function load(token,index=0) {
    const data=await request(`sites?page=${index}`,token);
    setSites(data.sites); setEvents(data.events); setPage(index);
  }
  async function perform(fn) {
    setBusy(true); setError('');
    try { await fn(); } catch(e) { setError(e.message==='Invalid login credentials'?'Email atau kata sandi salah.':e.message==='Failed to fetch'?'Koneksi terputus. Coba lagi.':e.message); } finally { setBusy(false); }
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
    if (!window.confirm(`Ubah ${site.slug}.${domain} ke status ${status==='active'?'aktif':'ditangguhkan'} dengan paket ${plan.toUpperCase()}?`)) return;
    await perform(async()=>{
      const {data}=await supabase.auth.getSession();
      if (!data.session) throw new Error('Sesi berakhir. Silakan masuk kembali.');
      await request('manage',data.session.access_token,{id:site.id,status,plan});
      await load(data.session.access_token,page);
    });
  }
  async function logout() {
    await supabase.auth.signOut();
    location.reload();
  }
  if (!sites) return <Auth {...{domain,consoleMode,signup,session,error,busy,submit,logout}}/>;
  return <Console {...{sites,events,page,change,busy,error,session,logout,domain}}
    load={index=>perform(async()=>{
      const {data}=await supabase.auth.getSession();
      if (!data.session) throw new Error('Sesi berakhir. Silakan masuk kembali.');
      await load(data.session.access_token,index);
    })}/>;
}
