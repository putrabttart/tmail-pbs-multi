import { AsyncLocalStorage } from 'node:async_hooks';
import { hasAccess } from '../billing';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export class HttpError extends Error {
  constructor(status, message, options = {}) {
    super(message);
    this.status = status;
    this.code = options.code;
    this.details = options.details;
  }
}

const context = new AsyncLocalStorage();
export const base = (process.env.PLATFORM_DOMAIN || 'localhost').toLowerCase();
export const local = base === 'localhost';
export const origin = (host = base) => local ? `http://${host}:${process.env.PORT || 3000}` : `https://${host}`;
export const siteHost = site => `${site.slug}.${base}`;
export const digest = value => crypto.createHash('sha256').update(value).digest('hex');
export const sessionName = local ? 'owner' : '__Host-owner';
export const cookieSettings = { httpOnly: true, sameSite: 'lax', secure: !local, path: '/', maxAge: 28800 };
let client;
export function platform() {
  if (!client) client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url,init) => fetch(url, { ...init, cache: 'no-store' }) }
  });
  return client;
}

export async function result(query) {
  const {data,error} = await query;
  if (error) {
    if (error.code === '23505') throw new HttpError(409,'Nama sudah dipakai. Pilih nama lain.');
    if (error.code === '23514') throw new HttpError(400,'Nama tidak valid atau dicadangkan platform.');
    if (error.code === 'P0001') throw new HttpError(409,'Batas paket tercapai.');
    console.error('Database',error.code,error.message);
    throw new HttpError(503,'Database tidak tersedia.');
  }
  return data;
}

export function hostOf(headers) {
  const host = (headers.get('host') || '').split(':')[0].toLowerCase();
  const tenantHost = headers.get('x-tmail-host');
  if (tenantHost) {
    const secret = process.env.TENANT_PROXY_SECRET;
    if (!secret || headers.get('x-tmail-secret') !== secret || host !== process.env.CF_WEB_ORIGIN) {
      throw new HttpError(403,'Proxy tidak valid');
    }
    if (tenantHost.endsWith(`.${base}`)) {
      const slug = tenantHost.slice(0,-base.length-1);
      if (!/^[a-z0-9-]{1,63}$/.test(slug) || slug==='console') throw new HttpError(400,'Subdomain tidak valid');
    } else if (tenantHost===base || base.endsWith(`.${tenantHost}`) || !/^(?:[a-z0-9-]{1,63}\.)+[a-z0-9-]{2,63}$/.test(tenantHost)) {
      throw new HttpError(400,'Domain tidak valid');
    }
    return tenantHost;
  }
  if (!/^[a-z0-9.-]+$/.test(host)) throw new HttpError(400,'Host tidak valid');
  return host;
}

export async function user(request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new HttpError(401,'Silakan masuk');
  const {data,error} = await platform().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401,'Sesi kedaluwarsa');
  return data.user;
}

export async function superAdmin(request) {
  if (hostOf(request.headers) !== `console.${base}`) throw new HttpError(404,'Tidak ditemukan');
  const actor = await user(request);
  if (!await result(platform().from('platform_admins').select('user_id').eq('user_id',actor.id).maybeSingle())) throw new HttpError(403,'Khusus super admin');
  return actor;
}

export async function resolveSite(host, {mail=false,admin=false}={}) {
  let query = platform().from('tenants').select('*,subscriptions(status,plan,period_end,plans(partner_api,domain_limit))');
  if (!mail && host.endsWith(`.${base}`)) {
    query = query.eq('slug',host.slice(0,-base.length-1));
  } else {
    const domain = await result(platform().from('app_domains').select('tenant_id').eq('name',host)
      .eq(mail?'active':'web_ready',true).maybeSingle());
    if (!domain) throw new HttpError(404,'Domain belum aktif');
    query = query.eq('id',domain.tenant_id);
  }
  const site = await result(query.maybeSingle());
  if (!site?.subscriptions) throw new HttpError(404,'Website tidak ditemukan');
  site.enabled = site.status === 'active' && hasAccess(site.subscriptions);
  if (!site.enabled && !admin) throw new HttpError(403,'Website ditangguhkan');
  return site;
}

export function currentSite() {
  const site = context.getStore();
  if (!site?.id) throw new HttpError(403,'Website tidak teridentifikasi');
  return site;
}

// service_role bypasses RLS. Never expose an unscoped builder to mail services.
export function scopedDb(site = currentSite()) {
  if (!site?.id) throw new HttpError(403,'Tenant diperlukan');
  const scope = row => ({ ...row, tenant_id:site.id });
  return { from(table) {
    if (!/^app_[a-z_]+$/.test(table)) throw new Error('Invalid tenant table');
    const source = platform().from(table);
    return {
      select: (...args) => source.select(...args).eq('tenant_id',site.id),
      delete: () => source.delete().eq('tenant_id',site.id),
      update: values => source.update(scope(values)).eq('tenant_id',site.id),
      insert: (values,options) => source.insert(Array.isArray(values)?values.map(scope):scope(values),options),
      upsert: (values,options) => source.upsert(Array.isArray(values)?values.map(scope):scope(values),{
        ...options,onConflict:`tenant_id,${options.onConflict}`
      })
    };
  }};
}

export async function requireAdmin(request) {
  const site = currentSite();
  if (hostOf(request.headers)!==siteHost(site)) throw new HttpError(403,'Gunakan subdomain resmi');
  const session = request.cookies.get(sessionName)?.value;
  if (session) {
    const row = await result(platform().from('owner_sessions').select('user_id').eq('digest',digest(session))
      .eq('tenant_id',site.id).gt('expires_at',new Date().toISOString()).maybeSingle());
    if (row?.user_id===site.owner_id) return;
  }
  if ((await user(request)).id!==site.owner_id) throw new HttpError(403,'Bukan pemilik website');
}

export async function limit(bucket,max) {
  if (!await result(platform().rpc('take_request',{p_bucket:digest(bucket),p_max:max}))) throw new HttpError(429,'Terlalu banyak permintaan, coba lagi satu menit.');
}

export function tenantRoute(handler) {
  return async (request,routeContext) => {
    try {
      const host = hostOf(request.headers);
      const path = new URL(request.url).pathname;
      const admin = path.startsWith('/api/admin/');
      const site = await resolveSite(host);
      if (admin && host!==siteHost(site)) throw new HttpError(403,'Gunakan subdomain resmi');
      if (admin && request.method!=='GET' && request.cookies.has(sessionName) && request.headers.get('origin')!==origin(host)) throw new HttpError(403,'Origin tidak sesuai');
      if (path.startsWith('/api/v1/') && !site.subscriptions.plans.partner_api) throw new HttpError(403,'API tidak termasuk paket');
      const params=await routeContext?.params;
      return await context.run(site,()=>handler(request,{params}));
    } catch (e) {
      return Response.json({error:e.status?e.message:'Layanan tidak tersedia'},{status:e.status||503});
    }
  };
}

export async function inbound(alias,callback) {
  const domain = alias.split('@')[1];
  const site = await resolveSite(domain,{mail:true});
  return context.run(site,callback);
}
