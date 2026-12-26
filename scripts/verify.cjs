const {poolerRoot}=require('./database.cjs');
const {Client}=require('pg');
const {createClient}=require('@supabase/supabase-js');
const crypto=require('node:crypto');
const http=require('node:http');
const assert=require('node:assert/strict');
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const port=Number(process.env.PORT||3147);
const host='localhost';
const seed=crypto.randomBytes(6).toString('hex');
const ids=[],sites=[];
function call(domain,path,body,headers={},expected=200) {
  const authority=domain+':'+port;
  return new Promise((resolve,reject)=>{
    const req=http.request({agent:false,hostname:'127.0.0.1',port,path,method:body?'POST':'GET',headers:{host:authority,origin:'http://'+authority,'content-type':'application/json',...headers}},res=>{
      let text='';res.on('data',chunk=>text+=chunk);res.on('end',()=>{
        let data;try{data=JSON.parse(text);}catch{data={};}
        if(res.statusCode!==expected) return reject(Error(`${path}: ${res.statusCode} expected ${expected}: ${data.error||'non-JSON'}`));
        resolve({...data,cookie:res.headers['set-cookie']?.[0]?.split(';')[0]});
      });
    });
    req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
}
async function run(){
  if (!process.env.CLOUDFLARE_EMAIL_WEBHOOK_SECRET || !['localhost',''].includes(process.env.PLATFORM_DOMAIN||'')) throw Error('Local test server required');
  const url=new URL(process.env.DIRECT_URL);url.search='';
  const ref=new URL(process.env.SUPABASE_URL).hostname.split('.')[0];
  if (process.env.QA_PROJECT_REF!==ref || (url.hostname!==`db.${ref}.supabase.co` && !url.username.endsWith('.'+ref))) throw Error('Set QA_PROJECT_REF to the isolated test project');
  const pg=new Client({connectionString:url.href,ssl:{ca:await poolerRoot(url),rejectUnauthorized:true}});
  await pg.connect();
  try {
    const anon=createClient(process.env.SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    assert.ok((await anon.from('tenants').select('*')).error);
    for(const letter of ['a','b']) {
      const slug=`qa${letter}${seed}`,email=`${slug}@example.com`,password=crypto.randomUUID();
      const owner=await db.auth.admin.createUser({email,password,email_confirm:true});
      if(owner.error) throw owner.error;
      ids.push(owner.data.user.id);
      const auth=await anon.auth.signInWithPassword({email,password});
      if(auth.error) throw auth.error;
      const authorization='Bearer '+auth.data.session.access_token;
      const {url}=await call(host,'/api/platform/open',{slug},{authorization});
      const domain=slug+'.localhost';
      const row=await db.from('tenants').select('id').eq('owner_id',owner.data.user.id).single();
      const id=row.data.id;
      const ticket=new URL(url).hash.slice(1);
      const {cookie}=await call(domain,'/api/platform/exchange',{ticket});
      assert.equal((await call(domain,'/api/platform/billing',null,{cookie})).enabled,false);
      await call(domain,'/api/admin/stats',null,{cookie},403);
      await pg.query("update public.subscriptions set plan='free',status='active',period_end=null where tenant_id=$1",[id]);
      if (letter==='a' && process.env.QA_BROWSER) {
        require('node:child_process').execFileSync(process.execPath,[process.env.QA_BROWSER,`http://${domain}:${port}/`,'--script','./scripts/ui-qa.mjs'],{stdio:'inherit',env:{...process.env,QA_COOKIE:cookie}});
      }
      sites.push({domain,cookie,id,authorization});
      await call(domain,'/api/platform/exchange',{ticket},{},401);
      await call(domain,'/api/platform/me',null,{cookie});
      await call(domain,'/api/admin/stats',null,{cookie});
      await call(domain,'/api/admin/domains',{name:slug+'.com',purpose:'email',dedicated:true},{cookie});
      for (const tld of ['net','org']) await call(domain,'/api/admin/domains',{name:slug+'.'+tld,purpose:'web',dedicated:true},{cookie});
      await call(domain,'/api/admin/domains',{name:slug+'.id',purpose:'web',dedicated:true},{cookie},409);
      await pg.query("update public.app_domains set verified_at=now(),step='ready',active=true where tenant_id=$1 and purpose='email'",[id]);
      const alias='demo@'+slug+'.com';
      await call(domain,'/api/admin/aliases',{address:alias,pin:'827316'},{cookie});
      await call(domain,'/api/admin/aliases',null,{cookie});
      const inbound=await call(host,'/api/webhooks/cloudflare-email',{to:alias,alias:'wrong@test.invalid',raw:'From: sender@example.com\r\nTo: fake@elsewhere.invalid\r\nSubject: QA\r\n\r\nTest'},{'x-webhook-secret':process.env.CLOUDFLARE_EMAIL_WEBHOOK_SECRET});
      const path='/api/messages?alias='+encodeURIComponent(alias);
      await call(domain,path,null,{},401);
      const pin={'x-inbox-pin':'827316','x-inbox-alias':alias};
      const list=await call(domain,path,null,pin);
      assert.equal(list.messages[0]?.id,inbound.id);
      await call(domain,'/api/messages/'+inbound.id,null,pin);
      await call(domain,'/api/messages/'+inbound.id,null,{'x-inbox-alias':alias},401);
      sites.at(-1).message=inbound.id;
      const key=await call(domain,'/api/admin/keys',{name:'QA'},{cookie});
      sites.at(-1).key=key.secret;
      await call(domain,'/api/v1/partner/health',null,{'x-api-key':key.secret});
      const api={'x-api-key':key.secret};
      await call(domain,'/api/v1/partner/aliases',{address:alias},api,409);
      const privateAlias='private@'+slug+'.com';
      await call(domain,'/api/v1/partner/aliases',{address:privateAlias},api);
      await call(domain,'/api/messages?alias='+encodeURIComponent(privateAlias),null,{},403);
      await call(domain,'/api/v1/partner/messages?alias='+encodeURIComponent(privateAlias),null,api);
      const rotate='/api/admin/keys/'+key.apiKey.id+'/rotate';
      const rotated=await call(domain,rotate,{},{cookie});
      await call(domain,rotate,{},{cookie},400);
      await call(domain,'/api/v1/partner/health',null,api,401);
      await call(domain,'/api/v1/partner/health',null,{'x-api-key':rotated.secret});
      sites.at(-1).key=rotated.secret;
      console.log('PASS owner, ticket replay, alias, webhook, PIN, key',letter);
    }
    const [a,b]=sites;
    await call(b.domain,'/api/admin/stats',null,{cookie:a.cookie},401);
    await call(b.domain,'/api/admin/stats',null,{authorization:a.authorization},403);
    await call(b.domain,'/api/admin/messages/'+a.message,null,{cookie:b.cookie},404);
    await call(b.domain,'/api/v1/partner/health',null,{'x-api-key':a.key},401);
    await call('console.localhost','/api/platform/sites',null,{authorization:a.authorization},403);
    await call('unknown-'+seed+'.localhost','/api/domains',null,{},404);
    await pg.query('insert into public.platform_admins(user_id) values ($1)',[ids[0]]);
    await call('console.localhost','/api/platform/sites',null,{authorization:a.authorization});
    await call('console.localhost','/api/platform/manage',{id:b.id,status:'suspended',plan:'pro'},{authorization:a.authorization});
    await call(b.domain,'/api/domains',null,{},403);
    console.log('PASS isolation, console roles, suspend, plans');
  } finally {
    try {
      await pg.query('begin');
      const owned='select id from public.tenants where owner_id=any($1::uuid[]) and slug like $2';
      for(const table of ['app_messages','app_partner_access_logs','app_partner_aliases','app_api_keys','app_aliases','app_domains','app_logs','app_audit','app_kv','owner_sessions','login_tickets','platform_events','subscriptions']) await pg.query(`delete from public.${table} where tenant_id in (${owned})`,[ids,'%'+seed]);
      await pg.query(`delete from public.tenants where id in (${owned})`,[ids,'%'+seed]);
      await pg.query('commit');
      for (const id of ids) {
        const {error}=await db.auth.admin.deleteUser(id);
        if(error) throw error;
      }
      console.log('Temporary fixtures removed');
    } finally {await pg.end();}
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
