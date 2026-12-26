import { resolveTxt, resolveMx, resolveNs } from 'node:dns/promises';
import { randomUUID } from 'node:crypto';
import { hasAccess } from '../billing';
import { getDomain } from 'tldts';
import { base, currentSite, scopedDb, result, HttpError, limit, platform } from './platform';

export async function adminDomains() {
  const domains = await result(scopedDb().from('app_domains').select('*').order('created_at'));
  return {domains:domains.map(d=>({
    ...d,createdAt:d.created_at,
    auto_check:!d.last_error || d.last_error.startsWith('TXT belum ditemukan') ||
      (d.retries<10 && /^(Domain belum dapat diakses melalui HTTPS|HTTPS belum mencapai|Pemeriksaan DNS atau Cloudflare gagal|Cloudflare (429|5\d\d))/.test(d.last_error))
  })), subscription:currentSite().subscriptions};
}

export async function addDomain({name,purpose='both',dedicated}) {
  name = String(name||'').trim().toLowerCase();
  if (getDomain(name,{allowPrivateDomains:true})!==name || !/^[a-z0-9.-]+$/.test(name) || name===base || base.endsWith('.'+name) || name.endsWith('.'+base)) throw new HttpError(400,'Gunakan domain utama khusus, misalnya contoh.id');
  if (!['email','web','both'].includes(purpose)) throw new HttpError(400,'Tujuan tidak valid');
  if (!dedicated) throw new HttpError(400,'Konfirmasi penggunaan domain khusus Emailqu.ID');
  await result(scopedDb().from('app_domains').insert({name,purpose}));
  return {ok:true};
}

async function cf(path,method='GET',body,routeAdmin=false) {
  if (!process.env.CF_API_TOKEN || !process.env.CF_ACCOUNT_ID) throw new HttpError(503,'Integrasi Cloudflare belum dikonfigurasi operator.');
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`,{
    method,cache:'no-store',signal:AbortSignal.timeout(12000),
    headers:{...(routeAdmin ? {'X-Auth-Email':process.env.CF_API_EMAIL,'X-Auth-Key':process.env.CF_API_KEY_GLOBAL} : {Authorization:`Bearer ${process.env.CF_API_TOKEN}`}), 'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  });
  const output = await response.json();
  if (!response.ok || !output.success) throw new HttpError(502,`Cloudflare ${response.status}: ${output.errors?.[0]?.message || 'Coba lagi'}`,{code:response.status});
  return output.result;
}

// Only manage the exact apex route of a verified zone on this account.
async function webRoute(root,name,remove=false) {
  if (!process.env.TENANT_PROXY_SECRET) return;
  const path = `${root}/workers/routes`;
  const pattern = `${name}/*`;
  const script = 'tmail-tenant-proxy';
  const routes = await cf(path);
  const route = routes.find(item=>item.pattern===pattern);
  if (route && route.script!==script) {
    if (remove) return;
    throw new HttpError(409,'Rute website sudah digunakan Worker lain. Hubungi operator.');
  }
  if (remove ? !route : route) return;
  const change = admin => remove ? cf(`${path}/${route.id}`,'DELETE',undefined,admin) : cf(path,'POST',{pattern,script},admin);
  try { await change(false); } catch (error) {
    if (error.code!==403 || !process.env.CF_API_EMAIL || !process.env.CF_API_KEY_GLOBAL) throw error;
    await change(true);
  }
}

// A recursive resolver can retain the previous delegation after Cloudflare activates a zone.
async function nameserversMatch(name,expected) {
  const matches=servers=>expected.length>0 && expected.length===servers.length &&
    expected.every(ns=>servers.includes(ns.toLowerCase()));
  const local=await dns(resolveNs,name).catch(()=>null);
  if (local && matches(local)) return true;
  const response=await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=NS`,{
    headers:{accept:'application/dns-json'},cache:'no-store',signal:AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new HttpError(502,'Pemeriksaan DNS atau Cloudflare gagal.');
  const answer=await response.json();
  if (answer.Status!==0) return false;
  const servers=(answer.Answer||[]).filter(record=>record.type===2 && record.name.toLowerCase().replace(/\.$/,'')===name)
    .map(record=>record.data.toLowerCase().replace(/\.$/,''));
  return matches(servers);
}

async function dns(lookup,name) {
  try { return await lookup(name); } catch(e) {
    if (['ENODATA','ENOTFOUND'].includes(e.code)) return [];
    throw e;
  }
}

// Dedicated, newly delegated zones only. Never adopt an unrelated zone or replace existing MX.
async function provision(row,save) {
  const {name,purpose} = row;
  const marker = `tmail=${row.verification}`;
  if (!row.zone_id) {
    const txt = await dns(resolveTxt,`_tmail.${name}`);
    if (!txt.some(parts=>parts.join('')===marker)) {
      await save({step:'verify',verified_at:null});
      return;
    }
    if ((await dns(resolveMx,name)).length) throw new HttpError(409,'Domain memiliki MX. Gunakan domain kosong khusus Emailqu.ID.');
    if (!row.verified_at) await save({verified_at:new Date().toISOString(),step:'zone'});
  }
  if (!row.zone_id) {
    const zones = await cf(`/zones?name=${name}&account.id=${process.env.CF_ACCOUNT_ID}`);
    if (zones.length) throw new HttpError(409,'Zona sudah ada. Operator harus memeriksa kepemilikan dan menautkan zona secara manual.');
    const zone = await cf('/zones','POST',{name,account:{id:process.env.CF_ACCOUNT_ID},type:'full',jump_start:false});
    await save({zone_id:zone.id,nameservers:zone.name_servers,step:'nameservers'});
    return;
  }
  const root = `/zones/${row.zone_id}`;
  const zone = await cf(root);
  if (zone.name!==name || zone.account.id!==process.env.CF_ACCOUNT_ID) throw new HttpError(409,'Zona tidak cocok');
  if (zone.status!=='active'||!await nameserversMatch(name,zone.name_servers)) {
    await save({step:'nameservers',active:false,web_ready:false});
    return;
  }
  if (purpose!=='email') {
    const target = process.env.CF_WEB_ORIGIN;
    if (!target || !/^[a-z0-9.-]+$/.test(target)) throw new HttpError(503,'CF_WEB_ORIGIN belum diatur');
    const records = await cf(`${root}/dns_records?name=${name}&type=CNAME`);
    let record = records.find(item=>item.comment===marker && item.content===target && item.proxied);
    if (!record) record = await cf(`${root}/dns_records`,'POST',{type:'CNAME',name,content:target,proxied:true,comment:marker});
    await save({record_id:record.id,step:'tls',active:false,web_ready:false});
    await webRoute(root,name);
    const certs = await cf(`${root}/ssl/certificate_packs`);
    if (!certs.some(c=>c.status==='active'&&c.hosts.includes(name))) return;
    const probe = await fetch(`https://${name}/api/platform/domain-probe`,{
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
    }).catch(()=>null);
    if (!probe?.ok || (await probe.json().catch(()=>null))?.proof!==row.verification) {
      throw new HttpError(409,'HTTPS belum mencapai website Emailqu.ID. Hubungi operator jika masalah berlanjut.');
    }
    await save({web_ready:true});
  }
  if (purpose!=='web') {
    const worker = process.env.CF_EMAIL_WORKER;
    if (!worker) throw new HttpError(503,'CF_EMAIL_WORKER belum diatur');
    const mx = await cf(`${root}/dns_records?type=MX&name=${name}`);
    if (mx.some(item=>!/^route[123]\.mx\.cloudflare\.net\.?$/i.test(item.content))) throw new HttpError(409,'Konflik MX, konfigurasi dihentikan.');
    const email = `${root}/email/routing`;
    const rulePath = `${email}/rules/catch_all`;
    const existing = await cf(rulePath);
    if (existing.enabled && existing.name!==marker) throw new HttpError(409,'Catch-all milik layanan lain masih aktif.');
    const settings = await cf(email);
    if (!settings.enabled && !mx.length) await cf(`${email}/dns`,'POST');
    if (!existing.enabled || existing.actions?.[0]?.value?.[0]!==worker) {
      const rule = await cf(rulePath,'PUT',{name:marker,enabled:true,matchers:[{type:'all'}],actions:[{type:'worker',value:[worker]}]});
      await save({rule_id:rule.id,step:'routing',active:false});
    }
    const current = await cf(rulePath);
    const exchange = await dns(resolveMx,name);
    const validMx = exchange.length && exchange.every(item=>/^route[123]\.mx\.cloudflare\.net\.?$/i.test(item.exchange));
    if (!current.enabled || current.actions?.[0]?.value?.[0]!==worker || !validMx) {
      await save({step:'routing',active:false});
      return;
    }
  }
  await save({active:purpose!=='web',step:'ready',retries:0});
}

async function unlink(row) {
  if (!row.zone_id) return;
  const path = `/zones/${row.zone_id}`;
  const marker = `tmail=${row.verification}`;
  if (row.purpose!=='web') {
    const url = `${path}/email/routing/rules/catch_all`;
    const rule = await cf(url);
    if (rule.name===marker && rule.enabled) await cf(url,'PUT',{name:marker,enabled:false,matchers:[{type:'all'}],actions:[{type:'drop'}]});
  }
  if (row.purpose!=='email') {
    const zone = await cf(path);
    if (zone.name!==row.name || zone.account.id!==process.env.CF_ACCOUNT_ID) throw new HttpError(409,'Zona tidak cocok');
    await webRoute(path,row.name,true);
    const records = await cf(`${path}/dns_records?type=CNAME&name=${row.name}`);
    for (const record of records.filter(r=>r.comment===marker)) await cf(`${path}/dns_records/${record.id}`,'DELETE');
  }
}

export async function checkDomain(site,name,remove=false) {
  const table = () => scopedDb(site).from('app_domains');
  const lock = randomUUID();
  const now = new Date();
  let claim=table().update({leased_by:lock,lease_until:new Date(+now+300000).toISOString(),checked_at:now.toISOString()}).eq('name',name);
  if (!remove) claim=claim.neq('step','ready').neq('step','removing');
  const row = await result(claim.or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`).select().maybeSingle());
  if (!row) throw new HttpError(409,'Domain sedang diproses atau tidak ditemukan');
  const save = async values => {
    await result(table().update(values).eq('name',name).eq('leased_by',lock).select('name').single());
    Object.assign(row,values);
  };
  try {
    if (remove || row.step==='removing') {
      await save({active:false,web_ready:false,step:'removing'});
      await unlink(row);
      await result(table().delete().eq('name',name).eq('leased_by',lock));
    } else {
      await provision(row,save);
      await save({last_error:null,retries:0});
    }
    return {ok:true,step:row.step};
  } catch(e) {
    const message = e.status?e.message:'Pemeriksaan DNS atau Cloudflare gagal.';
    await save({last_error:message,retries:row.retries+1});
    throw new HttpError(e.status||502,message);
  } finally {
    await result(table().update({lease_until:null,leased_by:null}).eq('name',name).eq('leased_by',lock));
  }
}

export async function updateDomain(name,body) {
  await limit(`domains:${currentSite().id}`,12);
  if (body.check) return checkDomain(currentSite(),name);
  if (typeof body.active!=='boolean') throw new HttpError(400,'Status tidak valid');
  const row = await result(scopedDb().from('app_domains').update({active:body.active}).eq('name',name)
    .eq('step','ready').neq('purpose','web').is('leased_by',null).select('name').maybeSingle());
  if (!row) throw new HttpError(409,'Selesaikan verifikasi lebih dahulu');
  return {ok:true};
}

export async function deleteDomain(name) {
  return checkDomain(currentSite(),name,true);
}

export async function processQueue() {
  const entries = await result(platform().from('app_domains').select('name,tenant_id,tenants!inner(status,subscriptions!inner(status,period_end))').eq('tenants.status','active').neq('tenants.subscriptions.status','expired').neq('step','ready').lt('retries',10)
    .or(`checked_at.is.null,checked_at.lt.${new Date(Date.now()-300000).toISOString()}`).order('checked_at',{nullsFirst:true}).limit(10));
  const tasks = entries.filter(row=>hasAccess(row.tenants.subscriptions)).map(row=>checkDomain({id:row.tenant_id},row.name));
  const jobs = await Promise.allSettled(tasks);
  return {processed:jobs.length,failed:jobs.filter(job=>job.status==='rejected').length};
}
