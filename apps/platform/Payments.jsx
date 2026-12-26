import {useState} from 'react';
import {dateWIB,rupiah,states,paymentMethods} from '@/lib/billing';
import PaymentSettings,{Approve} from './PaymentSettings';

export default function Payments({payments,busy,domain,paymentPage,loadPayments,billingAction}) {
  const [search,setSearch]=useState(paymentPage.search);
  const [state,setState]=useState(paymentPage.state);
  const [notice,setNotice]=useState('');
  async function action(name,body) {
    setNotice('');
    if (!await billingAction(name,body)) return;
    setNotice(name==='approve-payment'?'Pembayaran tercatat. Masa aktif sudah diperbarui.':'Status tagihan diperbarui dari Tokopay.');
  }
  return <div className="d-grid gap-3">
    <section className="tm-card p-3 p-md-4" aria-busy={busy}>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
        <div><h2 className="h5 fw-bold">Tagihan pelanggan</h2><p className="text-muted">Cari tagihan dari WhatsApp, lalu cocokkan dengan transaksi masuk.</p></div>
        <span className={`tm-state ${payments.settings.available?'':'paused'}`}>{paymentMethods[payments.settings.method]} · {payments.settings.available?'Dikonfigurasi':'Belum siap'}</span>
      </div>
      <form className="tm-payment-filters mb-3" onSubmit={e=>{
        e.preventDefault();
        setNotice('');
        loadPayments({page:0,search:search.trim(),state});
      }}>
        <label>Cari tagihan<input className="form-control mt-1" type="search" maxLength={80} placeholder="Referensi, subdomain, atau total (mis. 5.658)" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>Status<select className="form-select mt-1" value={state} onChange={e=>setState(e.target.value)}>
          <option value="">Semua status</option>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <button className="tm-primary" disabled={busy}><i className="bi bi-search" aria-hidden="true"/> Cari</button>
      </form>
      {(paymentPage.search || paymentPage.state) && <p className="small text-muted">Hasil untuk: {paymentPage.search || 'Semua tagihan'} · {states[paymentPage.state] || 'Semua status'}</p>}
      {notice && <p className="alert alert-success py-2" role="status">{notice}</p>}
      {!payments.orders.length && <p className="tm-empty">Tidak ada tagihan yang cocok.</p>}
      {payments.orders.map(row=><article key={row.ref} className="tm-invoice">
        <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
          <div><h3 className="h6 fw-bold mb-1">{row.tenants.slug}.{domain}</h3><p className="mb-0">{row.package_name} · {row.months} bulan · {paymentMethods[row.method]}</p></div>
          <div><strong>{rupiah(row.total??row.amount)}</strong> <span className={`tm-state ${row.state==='paid'?'':'paused'}`}>{states[row.state]}</span></div>
        </div>
        <p className="small text-muted text-break mb-2">{row.ref} · {dateWIB(row.created_at)}</p>
        {row.method==='static' && <p className="small mb-2">{row.merchant_name} · {rupiah(row.amount)} + {rupiah(row.total-row.amount)} kode unik</p>}
        {(row.payment_reference || (row.method==='tokopay' && row.trx)) && <p className="small text-break mb-2">Transaksi: {row.payment_reference || row.trx}</p>}
        {row.valid_until && <p className="small mb-0">Masa aktif setelah transaksi: {dateWIB(row.valid_until)}</p>}
        {['pending','expired'].includes(row.state) && (row.method==='static'?<Approve row={row} busy={busy} approve={body=>action('approve-payment',body)}/>:
          <button className="tm-secondary" disabled={busy||!payments.available} onClick={()=>action('reconcile',{ref:row.ref})}>Cek status Tokopay</button>)}
      </article>)}
      <div className="tm-pages px-0 pb-0"><button className="tm-secondary" disabled={busy||!paymentPage.page} onClick={()=>loadPayments({...paymentPage,page:paymentPage.page-1})}>Sebelumnya</button><span>Halaman {paymentPage.page+1}</span><button className="tm-secondary" disabled={busy||!payments.more} onClick={()=>loadPayments({...paymentPage,page:paymentPage.page+1})}>Berikutnya</button></div>
    </section>
    <PaymentSettings payments={payments} busy={busy} save={body=>billingAction('save-payment',body)}/>
  </div>;
}
