'use client';
import { useState,useEffect } from 'react';
import Auth from './Auth';
import Console from './Console';
import { supabase } from '@/lib/supabaseClient';

function emailLimitMessage(error) {
  if (error.code==='over_email_send_rate_limit' || /email rate limit exceeded/i.test(error.message)) {
    return 'Batas pengiriman email Emailqu.ID tercapai. Periksa kotak masuk dan folder spam. Jika email belum ada, coba lagi dalam satu jam.';
  }
  if (error.status===429 || error.code==='over_request_rate_limit') {
    return 'Terlalu banyak permintaan. Tunggu beberapa menit sebelum mencoba lagi.';
  }
  return null;
}

export default function Portal({domain,consoleMode=false,signup=false,paymentsReady=false,offers=[]}) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [sites,setSites]=useState(null);
  const [months,setMonths]=useState(offers[0]?.months);
  const [events,setEvents]=useState([]);
  const [payments,setPayments]=useState(null);
  const [page,setPage]=useState(0);
  const [paymentPage,setPaymentPage]=useState({page:0,search:'',state:''});
  const [session,setSession]=useState(null);
  const [pendingEmail,setPendingEmail]=useState('');
  const [confirmationToken,setConfirmationToken]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [resendAt,setResendAt]=useState(0);
  const [resent,setResent]=useState(false);
  async function request(action,token,body) {
    const response=await fetch('/api/platform/'+action,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const payload=await response.json().catch(()=>null);
    if (!response.ok || !payload) throw new Error(payload?.error || 'Layanan tidak dapat dihubungi. Coba lagi.');
    return payload;
  }
  function paymentQuery(filters) {
    return `payments?${new URLSearchParams(filters)}`;
  }
  async function load(token,index=0) {
    const [data,billing]=await Promise.all([request(`sites?page=${index}`,token),request(paymentQuery(paymentPage),token)]);
    setPayments({...billing,packages:data.packages});
    setSites(data.sites); setEvents(data.events); setPage(index);
  }
  async function perform(fn) {
    setBusy(true); setError('');
    try { await fn(); return true; } catch(e) { setError(e.message==='Invalid login credentials'?'Email atau kata sandi salah.':e.message==='Failed to fetch'?'Koneksi terputus. Coba lagi.':e.message); return false; } finally { setBusy(false); }
  }
  useEffect(()=>{
    const params=new URLSearchParams(window.location.hash.slice(1));
    if (!consoleMode && !signup && params.has('confirm')) {
      setConfirmationToken(params.get('confirm'));
      window.history.replaceState(null,'',window.location.pathname);
    }
    if (!consoleMode && params.get('error_code')==='otp_expired') {
      setError('Tautan sudah digunakan atau kedaluwarsa. Coba masuk jika email sudah dikonfirmasi, atau minta tautan baru.');
    }
    const selection=Number(new URLSearchParams(window.location.search).get('bulan'));
    if (offers.some(p=>p.months===selection)) setMonths(selection);
    supabase.auth.getSession().then(({data})=>{
      if (!data.session) return;
      setSession(data.session);
      if (consoleMode) perform(()=>load(data.session.access_token));
    });
  },[consoleMode,signup]);
  function confirmEmail() {
    if (busy || !confirmationToken) return;
    perform(async()=>{
      const {data,error}=await supabase.auth.verifyOtp({type:'email',token_hash:confirmationToken});
      if (error || !data.session) {
        if (error?.status===403 || error?.code==='otp_expired') {
          setConfirmationToken('');
          throw new Error('Tautan sudah digunakan atau kedaluwarsa. Silakan masuk. Jika email belum dikonfirmasi, Anda bisa meminta tautan baru setelah memasukkan kata sandi.');
        }
        throw new Error('Konfirmasi belum berhasil. Silakan coba lagi.');
      }
      setSession(data.session);
      setConfirmationToken('');
      setConfirmed(true);
    });
  }
  function resend() {
    if (busy || Date.now()<resendAt) return;
    perform(async()=>{
      setResent(false);
      const {error}=await supabase.auth.resend({type:'signup',email:pendingEmail,options:{emailRedirectTo:window.location.origin+'/login'}});
      if (error) {
        const message=emailLimitMessage(error);
        if (message) setResendAt(Date.now()+60000);
        throw new Error(message || 'Email belum dapat dikirim ulang. Coba lagi nanti.');
      }
      setResent(true);
      setResendAt(Date.now()+60000);
    });
  }
  async function submit(event) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const slug=form.get('slug');
    await perform(async()=>{
      let auth=session;
      if (!auth) {
        const credentials={email:form.get('email'),password:form.get('password')};
        const {data,error}=signup?await supabase.auth.signUp({...credentials,options:{data:{slug,months},emailRedirectTo:window.location.origin+'/login'}}):await supabase.auth.signInWithPassword(credentials);
        if (signup && error) {
          const message=emailLimitMessage(error);
          if (message) throw new Error(message);
          if (error.message?.includes('Error sending confirmation email')) {
            throw new Error('Email konfirmasi belum dapat dikirim. Coba lagi nanti atau hubungi pengelola Emailqu.ID.');
          }
        }
        if (error?.code==='email_not_confirmed' || (signup && !error && !data.session)) {
          setPendingEmail(credentials.email);
          setResendAt(error?0:Date.now()+60000);
          return;
        }
        if (error) throw error;
        if (!data.session) throw new Error('Periksa email untuk konfirmasi, lalu masuk kembali.');
        auth=data.session; setSession(auth);
      }
      if (consoleMode) return load(auth.access_token);
      const {url}=await request('open',auth.access_token,{slug:slug||auth.user.user_metadata.slug});
      const selected=signup?months:auth.user.user_metadata.months;
      window.location.assign(Number.isInteger(selected)?url.replace('#',`?bulan=${selected}#`):url);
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
  if (!sites) return <Auth {...{domain,consoleMode,signup,session,error,busy,submit,logout,pendingEmail,resend,resendAt,resent,confirmEmail,confirmed,months,setMonths,paymentsReady,offers}} confirming={!!confirmationToken}/>;
  return <Console {...{sites,events,page,change,busy,error,session,logout,domain,payments,paymentPage}}
    loadPayments={filters=>perform(async()=>{
      const {data}=await supabase.auth.getSession();
      if (!data.session) throw new Error('Sesi berakhir. Silakan masuk kembali.');
      const billing=await request(paymentQuery(filters),data.session.access_token);
      setPayments({...billing,packages:payments.packages});
      setPaymentPage(filters);
    })}
    billingAction={(action,body)=>perform(async()=>{
      const {data}=await supabase.auth.getSession();
      if (!data.session) throw new Error('Silakan masuk kembali.');
      await request(action,data.session.access_token,body);
      await load(data.session.access_token,page);
    })}
    load={index=>perform(async()=>{
      const {data}=await supabase.auth.getSession();
      if (!data.session) throw new Error('Sesi berakhir. Silakan masuk kembali.');
      await load(data.session.access_token,index);
    })}/>;
}
