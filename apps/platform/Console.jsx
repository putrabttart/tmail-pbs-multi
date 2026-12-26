import { useState } from 'react';
import { Workspace } from '../Workspace';
import {dateWIB,rupiah,states} from '@/lib/billing';
import Packages from './Packages';
import PaymentSettings,{Approve} from './PaymentSettings';

const menu=[
  {key:'sites',label:'Website',icon:'bi-window-stack',group:'Platform'},
  {key:'domains',label:'Domain',icon:'bi-globe2'},
  {key:'payments',label:'Pembayaran',icon:'bi-credit-card'},
  {key:'packages',label:'Paket & Harga',icon:'bi-tags'},
  {key:'history',label:'Riwayat aktivitas',icon:'bi-clock-history',group:'Pemantauan'}
];

export default function Console({sites,events,page,load,change,busy,error,session,logout,domain,payments,billingAction}) {
  const [section,setSection]=useState('sites');
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('');
  const term=query.trim().toLowerCase();
  const active=s=>s.status==='active' && s.billing_status!=='expired' && (!s.periodEnd || Date.parse(s.periodEnd)>Date.now());
  const matchingSites=sites.filter(site=>!filter||(filter==='active'?active(site):site.status===filter||site.plan===filter));
  const matches=(...values)=>values.some(value=>value?.toLowerCase().includes(term));
  const visible=matchingSites.filter(site=>matches(`${site.slug}.${domain}`,site.email,...site.domains.map(d=>d.name)));
  const domains=matchingSites.flatMap(site=>site.domains.filter(d=>matches(d.name,site.slug,site.email)).map(d=>({...d,site})));
  const history=section==='history';
  const showSites=section==='sites';
  const invoices=section==='payments';
  const [invoiceSearch,setInvoiceSearch]=useState('');
  const rows=payments.orders.filter(row=>[row.ref,row.tenants.slug,String(row.total||row.amount),row.package_name].some(v=>v.toLowerCase().includes(invoiceSearch.trim().toLowerCase())));
  const catalog=section==='packages';
  const metrics=[['Website','bi-window-stack',sites.length],['Aktif','bi-check-circle',sites.filter(active).length],['Paket Pro','bi-gem',sites.filter(s=>s.plan==='pro').length],['Domain khusus','bi-globe2',sites.reduce((n,s)=>n+s.domains.length,0)]];
  return <Workspace admin items={menu} section={section} setSection={setSection} email={session.user.email} logout={logout} refresh={()=>load(page)} busy={busy}>
    <div className="tm-heading"><div><h1>{catalog?'Paket & Harga':invoices?'Pembayaran':history?'Riwayat aktivitas':showSites?'Kelola website':'Domain pelanggan'}</h1>
      <p>{catalog?'Atur pilihan langganan TMail Pro di halaman harga, pendaftaran, dan dashboard pelanggan.':invoices?'Atur metode QRIS dan verifikasi pembayaran pelanggan.':history?'Hingga 20 perubahan terakhir.':showSites?'Pantau aktivitas website dan kelola akses pelanggan.':'Periksa progres aktivasi dan kendala DNS pelanggan.'}</p></div></div>
    {error && <div className="alert alert-warning" role="alert">{error}</div>}
    {catalog ? <Packages offers={payments.packages} busy={busy} save={body=>billingAction('save-package',body)}/>:invoices ? <section className="tm-card p-3">
      <PaymentSettings payments={payments} busy={busy} save={body=>billingAction('save-payment',body)}/>
      <h2 className="h5">Tagihan pelanggan</h2>
      <p>Tokopay: {payments.available?'dikonfigurasi':'belum dikonfigurasi'} · Email: {payments.email?'dikonfigurasi':'belum dikonfigurasi'}</p>
      <input className="form-control mb-3" type="search" placeholder="Cari referensi, website, atau total di halaman ini" aria-label="Cari tagihan di halaman ini" value={invoiceSearch} onChange={e=>setInvoiceSearch(e.target.value)}/>
      {rows.map(row=><article className="tm-event flex-wrap" key={row.ref}>
        <div className="text-break"><strong>{row.tenants.slug} · {row.package_name} · {row.months} bulan · {rupiah(row.total||row.amount)} · {states[row.state]}</strong>
          <p>{row.ref} · {dateWIB(row.created_at)}</p>
          <small>{row.method==='static'?`QRIS Statis · ${row.merchant_name} · ${rupiah(row.amount)} + ${rupiah(row.total-row.amount)}`:`Tokopay · ${row.trx||'—'}`}</small>
          {row.valid_until && <small>Aktif hingga {dateWIB(row.valid_until)}</small>}</div>
        {['pending','expired'].includes(row.state) && (row.method==='static'?<Approve row={row} busy={busy} approve={body=>billingAction('approve-payment',body)}/>:<button className="tm-secondary" disabled={busy||!payments.available} onClick={()=>billingAction('reconcile',{ref:row.ref})}>Cek Tokopay</button>)}
      </article>)}
      {!rows.length && <p>Tidak ada tagihan yang cocok di halaman ini.</p>}
      <div className="tm-pages"><button className="tm-secondary" disabled={busy||!page} onClick={()=>load(page-1)}>Sebelumnya</button>Halaman {page+1}<button className="tm-secondary" disabled={busy||payments.orders.length<50} onClick={()=>load(page+1)}>Berikutnya</button></div>
    </section>:history ? <section className="tm-card">{events.length===0 && <p className="tm-empty">Belum ada perubahan.</p>}
      {events.map(e=><article className="tm-event" key={e.id}><i className="bi bi-clock-history"/><div><strong>{e.action==='manage'?'Perubahan website':e.action}</strong>
        <p>{sites.find(s=>s.id===e.tenant_id)?.slug||e.tenant_id||'Platform'} · {Object.entries(e.detail||{}).map(([k,v])=>`${k}: ${typeof v==='object'?JSON.stringify(v):v}`).join(' · ')}</p></div>
        <small>{new Date(e.created_at).toLocaleString('id-ID')}</small></article>)}
    </section>:<>
      {showSites && <div className="tm-metrics" aria-label="Ringkasan website di halaman ini">{metrics.map(([name,icon,total])=><article className="tm-card" key={name}><i className={`bi ${icon}`}/><span>{name}</span><strong>{total}</strong></article>)}</div>}
      <section className="tm-card tm-directory" aria-busy={busy}>
        <div className="tm-tools"><div className="tm-field"><i className="bi bi-search"/><input aria-label="Cari di halaman ini" type="search" placeholder="Cari website, email, atau domain" value={query} onChange={e=>setQuery(e.target.value)}/></div>
          <select className="form-select" aria-label="Filter website" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">Semua website</option><option value="active">Aktif</option><option value="suspended">Ditangguhkan</option><option value="free">Paket Free</option><option value="pro">Paket Pro</option>
          </select></div>
        <p className="tm-scroll-hint">Geser tabel ke samping untuk melihat semua kolom.</p>
        <div className="table-responsive" tabIndex={0} role="region" aria-label={showSites?'Tabel website':'Tabel domain'}><table className="table align-middle mb-0"><thead><tr>{(showSites?['Website / Pemilik','Domain','Aktivitas','Paket','Status','Tindakan']:['Domain','Website','Tahap','Keterangan']).map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{showSites?visible.map(s=><tr key={s.id}><td><a href={s.url} target="_blank" rel="noreferrer">{s.slug}.{domain} <i className="bi bi-arrow-up-right"/></a><small>{s.email}</small></td>
            <td>{s.domains.length?s.domains.map(d=><div key={d.name}>{d.name}<small>{d.last_error||d.step}</small></div>):'—'}</td>
            <td>{s.aliases} alias<small>{s.messages} pesan</small></td>
            <td>{s.periodEnd || s.billing_status==='expired'?'Pro':<select aria-label={`Paket ${s.slug}`} className="form-select" value={s.plan} disabled={busy} onChange={e=>change(s,s.status,e.target.value)}><option value="free">Free</option><option value="pro">Pro</option></select>}</td>
            <td><span className={'tm-state '+(active(s)?'':'paused')}>{s.status!=='active'?'Ditangguhkan':active(s)?'Aktif':s.periodEnd?'Kedaluwarsa':'Belum bayar'}</span>
              <small>{s.periodEnd?dateWIB(s.periodEnd):s.billing_status==='active'?'Akses lama':''}</small>
              {(s.periodEnd || s.billing_status==='expired') && <select className="form-select mt-2" value="" disabled={busy} aria-label={`Tambah masa aktif ${s.slug}`} onChange={e=>{
                const months=Number(e.target.value);
                if (window.confirm(`Tambahkan ${months} bulan Pro secara manual untuk ${s.slug} tanpa transaksi QRIS?`)) billingAction('grant',{id:s.id,months});
              }}><option value="" disabled>Tambah masa aktif</option>{payments.packages.filter(p=>p.active).map(p=><option key={p.months} value={p.months}>{p.name} · {p.months} bulan</option>)}</select>}
            </td>
            <td><button className="tm-secondary" disabled={busy} onClick={()=>change(s,s.status==='active'?'suspended':'active',s.plan)}>{s.status==='active'?'Tangguhkan':'Aktifkan'}</button></td>
          </tr>):domains.map(d=><tr key={d.name}><td>{d.name}</td><td><a href={d.site.url}>{d.site.slug}</a></td><td>{d.step}</td><td>{d.last_error||'—'}</td></tr>)}</tbody>
        </table></div>
        {!(showSites?visible:domains).length && <div className="tm-empty"><i className="bi bi-search"/> Tidak ada {showSites?'website':'domain'} yang cocok di halaman ini.</div>}
        <div className="tm-pages"><span>Halaman {page+1} · {sites.length} website</span>
          <button aria-label="Halaman sebelumnya" className="tm-secondary" disabled={!page||busy} onClick={()=>load(page-1)}><i className="bi bi-chevron-left"/></button>
          <button aria-label="Halaman berikutnya" className="tm-secondary" disabled={busy||sites.length<50} onClick={()=>load(page+1)}><i className="bi bi-chevron-right"/></button>
        </div>
      </section>
    </>}
  </Workspace>;
}
