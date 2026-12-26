'use client';
import { useEffect, useRef, useState } from 'react';

export function Brand() {
  return <a className="tm-brand" href="/" aria-label="Emailqu.ID, beranda">
    <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#008673"/>
      <path d="M7 12h26L20 22zM7 16l11 8v6H9q-2 0-2-2zm26 0L22 24v6h9q2 0 2-2z" fill="white"/>
    </svg><span>Emailqu<span className="tm-brand-suffix">.ID</span></span>
  </a>;
}

export function Workspace({admin=false,items,section,setSection,email,logout,refresh,busy,children}) {
  const [open,setOpen]=useState(false);
  const toggle=useRef(null);
  const closeButton=useRef(null);
  const restoreFocus=useRef(false);
  const role=admin?'Super Admin':'Dashboard';
  const current=items.find(item=>item.key===section)?.label;
  function closeMenu() {
    restoreFocus.current=true;
    setOpen(false);
  }
  useEffect(()=>{
    if (!open) {
      if (restoreFocus.current) toggle.current?.focus();
      restoreFocus.current=false;
      return;
    }
    closeButton.current?.focus();
    const desktop = window.matchMedia('(min-width: 992px)');
    const closeOnDesktop = event => { if (event.matches) setOpen(false); };
    const closeOnEscape = event => { if (event.key === 'Escape') closeMenu(); };
    desktop.addEventListener('change', closeOnDesktop);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('keydown', closeOnEscape);
    };
  },[open]);
  useEffect(()=>{ window.scrollTo(0,0); },[section]);
  useEffect(()=>{document.title=`${current} · ${role} Emailqu.ID`;},[current,role]);
  return <div className="tm-work">
    {open && <button tabIndex={-1} aria-label="Tutup navigasi" className="tm-mask" onClick={closeMenu}/>}
    <aside id="workspace-sidebar" className={open?'tm-side expanded':'tm-side'}>
      <div className="tm-bar"><Brand/><button ref={closeButton} className="tm-mobile" aria-label="Tutup menu" onClick={closeMenu}><i className="bi bi-x-lg"/></button></div>
      <nav aria-label="Menu utama">{items.map(item=><div key={item.key}>
        {item.group && <div className="tm-group">{item.group}</div>}
        <button aria-current={section===item.key?'page':undefined} onClick={()=>{setSection(item.key);if(open)closeMenu();}}>
          <i className={`bi ${item.icon}`} aria-hidden="true"/>{item.label}
        </button>
      </div>)}</nav>
      <div className="tm-account"><span>{email?.[0]?.toUpperCase() || 'T'}</span><div><strong>{admin?role:'Pemilik website'}</strong><small title={email}>{email}</small></div>
        <button title="Keluar" aria-label="Keluar" onClick={logout}><i className="bi bi-box-arrow-right"/></button></div>
    </aside>
    <div className="tm-body" inert={open ? '' : undefined}>
      <header className="tm-bar"><div><button ref={toggle} className="tm-mobile" aria-label="Buka menu" aria-expanded={open} aria-controls="workspace-sidebar" onClick={()=>setOpen(true)}><i className="bi bi-list"/></button>
        <span>{role}</span><i className="bi bi-chevron-right"/><strong>{current}</strong></div>
        <div><button className="tm-secondary" onClick={refresh} disabled={busy} aria-label="Muat ulang data"><i className={`bi bi-arrow-clockwise ${busy?'tm-spin':''}`}/><span>Muat ulang</span></button>
        {!admin && <a href="/" className="tm-secondary" target="_blank" rel="noreferrer">Buka website <i className="bi bi-box-arrow-up-right"/></a>}</div>
      </header>
      <main className="tm-main">{children}</main>
      <footer className="tm-foot"><span>© {new Date().getFullYear()} Emailqu.ID</span><span>{admin?'Konsol platform':'Panel pelanggan'}</span></footer>
    </div>
  </div>;
}
