import { useEffect, useState } from 'react';
import { Brand } from '../Workspace';
import { rupiah } from '@/lib/billing';

function MailArt() {
  return <svg className="tm-art" viewBox="0 0 490 318" aria-hidden="true">
    <defs>
      <linearGradient id="front" x2="1" y2="1"><stop stopColor="#27cbb1"/><stop offset="1" stopColor="#008572"/></linearGradient>
      <linearGradient id="fold" x2="0" y2="1"><stop stopColor="#58e5c4"/><stop offset="1" stopColor="#0baf96"/></linearGradient>
      <pattern id="dots" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.3" fill="#8bcdbe"/></pattern>
    </defs>
    <circle cx="245" cy="163" r="146" fill="#caf3e7"/><circle cx="245" cy="163" r="121" fill="#b4ecdf"/>
    <path fill="url(#dots)" d="M43 152h92v90H43zM340 59h83v88h-83z"/>
    <path d="M76 94C-44 223 368 327 430 176Q457 117 361 95" stroke="#379c91" strokeWidth="2" strokeDasharray="5 7" fill="none"/>
    <g transform="rotate(-8 245 173)">
      <rect x="137" y="127" width="225" height="149" rx="16" fill="#69cdb7" opacity=".45"/>
      <path d="M134 134L235 55Q245 47 256 55L356 134V259H134Z" fill="#006f63"/>
      <rect x="159" y="75" width="172" height="158" rx="10" fill="white"/>
      <circle cx="194" cy="111" r="17" fill="#e0f8f2"/><text x="181" y="119" fontWeight="800" fill="#008774" fontSize="24">@</text>
      <path d="M226 106h73m-73 13h47m-87 27h118m-118 16h93" stroke="#c6deda" strokeWidth="7" strokeLinecap="round"/>
      <path d="M134 134L245 210L356 134V250Q356 265 341 265H149Q134 265 134 250Z" fill="url(#front)"/>
      <path d="M137 260L233 184Q245 175 257 184L353 260Q349 265 341 265H149Q140 265 137 260" fill="url(#fold)"/>
    </g>
    <g transform="translate(361 12) rotate(12)"><path fill="#133e48" d="M0 47L93 0L68 83L39 61L24 78L24 55Z"/><path fill="#4db7ad" d="M24 55L93 0L39 61L24 78Z"/></g>
    <g fill="#ffad57"><path d="M101 44l5 15 15 5-15 5-5 15-5-15-15-5 15-5zM398 229l4 12 12 4-12 4-4 12-4-12-12-4 12-4z"/><circle cx="73" cy="170" r="6"/></g>
    <circle cx="122" cy="234" r="29" fill="white"/><circle cx="122" cy="234" r="22" fill="#007e70"/><path d="M112 234l7 7 13-15" stroke="white" strokeWidth="4" fill="none" strokeLinecap="round"/>
  </svg>;
}

function Confirmation({pendingEmail,resend,resendAt,resent,error,busy}) {
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    const update=()=>setSeconds(Math.max(0,Math.ceil((resendAt-Date.now())/1000)));
    update();
    if (resendAt<=Date.now()) return;
    const timer=setInterval(()=>{
      update();
      if (Date.now()>=resendAt) clearInterval(timer);
    },1000);
    return ()=>clearInterval(timer);
  },[resendAt]);
  return <div className="tm-confirm">
    <i className="bi bi-envelope-check" aria-hidden="true"/>
    <h1>Periksa email Anda</h1>
    <p>Untuk mengaktifkan akun, buka email dari Emailqu.ID di <strong>{pendingEmail}</strong> lalu pilih tombol konfirmasi.</p>
    <div className="tm-mail-tip">Belum menerima email? Periksa folder spam atau pastikan alamat email Anda benar.</div>
    {error && <div role="alert" className="alert alert-warning mt-3">{error}</div>}
    {resent && <div role="status" className="mt-3">Permintaan terkirim. Gunakan tautan terbaru di kotak masuk Anda.</div>}
    <button type="button" className="tm-primary" onClick={resend} disabled={busy || seconds>0}>{busy?'Mengirim…':seconds?`Kirim ulang dalam ${seconds} detik`:'Kirim ulang email'}</button>
    <div className="tm-switch">Sudah konfirmasi? <a href="/login">Masuk</a> · <a href="/register">Ganti email</a></div>
  </div>;
}

export default function Auth({domain,consoleMode,signup,session,error,busy,submit,logout,months,setMonths,paymentsReady,offers,...confirmation}) {
  const [shown,setShown]=useState(false);
  const title=consoleMode?'Konsol super admin':confirmation.confirmed?'Email berhasil dikonfirmasi':session?'Lanjut ke dashboard':signup?'Buat akun':'Selamat datang kembali';
  return <div className="tm-auth">
    <header><Brand/>{session?<button className="tm-secondary" onClick={logout}>Keluar</button>:consoleMode?<span><i className="bi bi-shield-lock me-2"/>Super Admin</span>:<div>{signup?'Sudah punya akun?':'Belum punya akun?'} <a className="tm-secondary" href={signup?'/login':'/register'}>{signup?'Masuk':'Daftar'} <i className="bi bi-arrow-up-right"/></a></div>}</header>
    <main>
      <section className="tm-intro">
        <MailArt/>
        <h2>{consoleMode?'Kelola platform Emailqu.ID.':signup?'Website email Anda sendiri.':'Satu tempat untuk semua alias.'}</h2>
        <p>{consoleMode?'Pantau website, atur paket pelanggan, dan tinjau riwayat perubahan.':'Atur domain, buat alias email sementara, dan baca pesan masuk dari satu dashboard.'}</p>
      </section>
      <section className="tm-formbox">
        {confirmation.confirming ? <div className="tm-confirm">
          <i className="bi bi-envelope-check" aria-hidden="true"/>
          <h1>Aktifkan akun Emailqu.ID</h1>
          <p>Konfirmasikan alamat email Anda untuk melanjutkan ke pengaturan website.</p>
          {session && <p>Anda sedang masuk sebagai <strong>{session.user.email}</strong>. Konfirmasi akan beralih ke akun yang menerima tautan ini.</p>}
          {error && <div role="alert" className="alert alert-warning">{error}</div>}
          <button type="button" className="tm-primary" disabled={busy} onClick={confirmation.confirmEmail}>{busy?'Mengonfirmasi…':'Konfirmasi dan masuk'}</button>
        </div> : confirmation.pendingEmail && !session ? <Confirmation {...confirmation} error={error} busy={busy}/> : <form onSubmit={submit}>
          <h1>{title}</h1>
          <p>{session?session.user.email:consoleMode?'Gunakan akun pengelola platform untuk masuk.':!signup?'Masuk untuk mengelola website email Anda.':paymentsReady?'Verifikasi email dahulu, lalu bayar lewat QRIS di dashboard.':'QRIS belum tersedia. Setelah verifikasi email, hubungi pengelola Emailqu.ID untuk aktivasi manual.'}</p>
          {signup && !consoleMode && <><label htmlFor="months">Emailqu.ID Pro · Pilih durasi</label>
            <select id="months" className="form-select" value={months} onChange={e=>setMonths(Number(e.target.value))}>
              {offers.map(p=><option key={p.months} value={p.months}>{p.name} · {p.months} bulan · {rupiah(p.amount)}</option>)}
            </select></>}
          {error && <div className="alert alert-warning" role="alert">{error}</div>}
          {!session && <>
            <label htmlFor="email">Alamat email</label>
            <div className="tm-field"><i className="bi bi-envelope"/><input id="email" name="email" autoComplete="email" type="email" placeholder="nama@contoh.com" required/></div>
            <label htmlFor="password">Kata sandi</label>
            <div className="tm-field"><i className="bi bi-lock"/><input id="password" name="password" autoComplete={signup?'new-password':'current-password'} type={shown?'text':'password'} placeholder={signup?'Minimal 10 karakter':'Masukkan kata sandi'} minLength={signup?10:1} required/>
              <button type="button" aria-label={shown?'Sembunyikan kata sandi':'Tampilkan kata sandi'} onClick={()=>setShown(!shown)}><i className={`bi bi-eye${shown?'-slash':''}`}/></button></div>
          </>}
          {!consoleMode && (signup||session) && <>
            <label htmlFor="slug">Subdomain</label>
            <div className="tm-field"><i className="bi bi-globe2"/><input id="slug" name="slug" defaultValue={session?.user.user_metadata.slug||''} pattern="[a-z][a-z0-9\-]{1,28}[a-z0-9]" placeholder="toko" required={signup} aria-describedby="slug-help"/><span>.{domain}</span></div>
            <small id="slug-help">{session?'Kosongkan jika sudah memiliki website. ':''}Gunakan 3–30 karakter, diawali huruf kecil. Boleh memakai angka dan tanda hubung di tengah.</small>
          </>}
          <button className="tm-primary" disabled={busy}>{busy?'Memproses…':signup&&!session?'Daftar dan buat website':consoleMode?'Masuk ke konsol':session?'Buka dashboard':'Masuk'}<i className="bi bi-arrow-right"/></button>
          {!consoleMode && !session && <div className="tm-switch">{signup?'Sudah punya akun?':'Belum punya akun?'} <a href={signup?'/login':'/register'}>{signup?'Masuk':'Daftar'}</a></div>}
        </form>}
      </section>
    </main>
    <footer className="tm-foot"><span>© {new Date().getFullYear()} Emailqu.ID</span><span><i className="bi bi-globe2 me-2"/>Bahasa Indonesia</span></footer>
  </div>;
}
