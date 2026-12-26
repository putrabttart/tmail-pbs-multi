import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { platform, user, superAdmin, base, local, hostOf, origin, siteHost, digest, sessionName, cookieSettings, result, resolveSite, HttpError, limit } from '@/lib/server/platform';
import { processQueue } from '@/lib/server/domains';
import { adminBilling,callback,checkout,maintainBilling,ownerBilling,verifyOrder } from '@/lib/server/billing';
import { packages,savePackage,savePayment,approvePayment } from '@/lib/server/billing';
import { configured, MerchantAccessError, verifyMerchant } from '@/lib/server/tokopay.mjs';

export const dynamic = 'force-dynamic';
const token = () => randomBytes(32).toString('hex');
const json = data => NextResponse.json(data,{headers:{'Cache-Control':'private, no-store'}});
const error = e => NextResponse.json({error:e.status?e.message:'Layanan tidak tersedia'},{status:e.status||500});

async function ownerSite(request,host) {
  const site=await resolveSite(host,{admin:true});
  const session=request.cookies.get(sessionName)?.value;
  if (!session || siteHost(site)!==host) throw new HttpError(401,'Silakan masuk');
  const owner=await result(platform().from('owner_sessions').select('user_id').eq('digest',digest(session))
    .eq('tenant_id',site.id).gt('expires_at',new Date().toISOString()).maybeSingle());
  if (owner?.user_id!==site.owner_id) throw new HttpError(401,'Silakan masuk');
  return site;
}

export async function GET(request,{params}) {
  try {
    const {action}=await params;
    const host = hostOf(request.headers);
    if (action==='config' && [base,`console.${base}`].includes(host)) return json({base,console:host!==base});
    if (action==='domain-probe') {
      const row=await result(platform().from('app_domains').select('verification').eq('name',host).not('verified_at','is',null).maybeSingle());
      if (!row) throw new HttpError(404,'Domain tidak ditemukan');
      return json({proof:row.verification});
    }
    if (action==='me' || action==='billing') {
      const site=await ownerSite(request,host);
      const info = await result(platform().from('site_directory').select('email,plan,domain_limit').eq('id',site.id).single());
      if (action==='billing') return json(await ownerBilling(site));
      return json({...info,enabled:site.enabled,suspended:site.status!=='active',periodEnd:site.subscriptions.period_end,checkout:site.subscriptions.status==='expired'||!!site.subscriptions.period_end});
    }
    if (!['sites','payments'].includes(action)) throw new HttpError(404,'Tidak ditemukan');
    await superAdmin(request);
    const filters=request.nextUrl.searchParams;
    const page=Math.min(100000,Math.max(0,parseInt(filters.get('page'),10)||0));
    if (action==='payments') return json(await adminBilling(page,{search:filters.get('search'),state:filters.get('state')}));
    const [sites,events] = await Promise.all([
      result(platform().from('site_directory').select('*').order('created_at',{ascending:false}).range(page*50,page*50+49)),
      result(platform().from('platform_events').select('*').order('id',{ascending:false}).limit(20))
    ]);
    const domains = sites.length?await result(platform().from('app_domains').select('tenant_id,name,step,last_error,active,web_ready,ready_at').in('tenant_id',sites.map(site=>site.id))):[];
    const periods=sites.length?await result(platform().from('subscriptions').select('tenant_id,period_end').in('tenant_id',sites.map(s=>s.id))):[];
    return json({sites:sites.map(site=>({...site,periodEnd:periods.find(p=>p.tenant_id===site.id)?.period_end,url:origin(siteHost(site)),domains:domains.filter(d=>d.tenant_id===site.id)})),events,packages:await packages(true)});
  } catch(e) { return error(e); }
}

export async function POST(request,{params}) {
  try {
    const {action}=await params;
    const host = hostOf(request.headers);
    const db = platform();
    if (action==='tokopay') {
      if (host!==base) throw new HttpError(404,'Tidak ditemukan');
      await callback(await request.json().catch(()=>null));
      return json({status:true});
    }
    if (action==='cron' || action==='billing-cron' || action==='verify-merchant') {
      if (host!==base || !process.env.CRON_SECRET || request.headers.get('authorization')!==`Bearer ${process.env.CRON_SECRET}`) throw new HttpError(403,'Ditolak');
      if (action==='verify-merchant') {
        await limit('tokopay:merchant',4);
        if (!configured()) return json({merchant:'missing'});
        try {
          await verifyMerchant();
          return json({merchant:'verified'});
        } catch (e) {
          return json({merchant:e instanceof MerchantAccessError?'denied':'unavailable'});
        }
      }
      return json(action==='cron'?await processQueue():await maintainBilling());
    }
    if (request.headers.get('origin')!==origin(host) || !request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(403,'Origin tidak sesuai');
    const body = await request.json();
    if (['grant','reconcile','save-package','save-payment','approve-payment'].includes(action)) {
      const actor=await superAdmin(request);
      if (action==='save-payment') return json(await savePayment(actor,body));
      if (action==='approve-payment') return json(await approvePayment(actor,body));
      if (action==='save-package') return json(await savePackage(actor,body));
      if (action==='reconcile') return json({state:await verifyOrder(body.ref)});
      if (!(await packages()).some(p=>p.months===body.months)) throw new HttpError(400,'Paket tidak aktif.');
      await result(db.rpc('extend_access',{p_site:body.id,p_months:body.months,p_ref:null,p_actor:actor.id}));
      return json({ok:true});
    }
    if (action==='checkout' || action==='check-payment') {
      const site=await ownerSite(request,host);
      if (action==='checkout') return json(await checkout(site,body));
      await verifyOrder(body.ref,site);
      return json(await ownerBilling(site));
    }
    if (action==='manage') {
      const actor = await superAdmin(request);
      const sub=await result(db.from('subscriptions').select('status,period_end').eq('tenant_id',body.id).single());
      if ((sub.period_end || sub.status==='expired') && body.plan!=='pro') throw new HttpError(400,'Langganan menggunakan paket Pro.');
      await result(db.rpc('manage_site',{p_id:body.id,p_actor:actor.id,p_status:body.status,p_plan:body.plan}));
      return json({ok:true});
    }
    if (action==='logout' || action==='exchange') {
      const reply = json({ok:true});
      if (action==='logout') {
        await result(db.from('owner_sessions').delete().eq('digest',digest(request.cookies.get(sessionName)?.value||'')));
        reply.cookies.set(sessionName,'',{...cookieSettings,maxAge:0});
      } else {
        const site = await resolveSite(host,{admin:true});
        const session = token();
        if (siteHost(site)!==host || !body.ticket || !await result(db.rpc('exchange_ticket',{p_digest:digest(body.ticket),p_site:site.id,p_session:digest(session)}))) throw new HttpError(401,'Tautan kedaluwarsa. Masuk ulang.');
        reply.cookies.set(sessionName,session,cookieSettings);
      }
      return reply;
    }
    if (host!==base || action!=='open') throw new HttpError(404,'Tidak ditemukan');
    const actor = await user(request);
    if (!actor.email_confirmed_at) throw new HttpError(403,'Konfirmasikan email sebelum melanjutkan.');
    await limit(`site:${actor.id}`,10);
    let site = await result(db.from('tenants').select('*').eq('owner_id',actor.id).maybeSingle());
    if (!site) {
      const slug = String(body.slug||'').trim().toLowerCase();
      if (!slug) throw new HttpError(409,'Pilih nama subdomain untuk melanjutkan.');
      site = await result(db.rpc('create_site',{p_owner:actor.id,p_slug:slug}).single());
    }
    const ticket = token();
    await result(db.from('login_tickets').insert({digest:digest(ticket),user_id:actor.id,tenant_id:site.id}));
    return json({url:`${origin(siteHost(site))}/admin/login#${ticket}`});
  } catch(e) { return error(e); }
}
