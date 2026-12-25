const { Client } = require('pg');
const fs = require('node:fs');
const net = require('node:net');
const tls = require('node:tls');
const { once } = require('node:events');
require('@next/env').loadEnvConfig(process.cwd());

// Supabase pooler includes the root in its chain. Pin the root before sending credentials.
async function poolerRoot(url) {
  const socket = net.connect(Number(url.port), url.hostname);
  socket.setTimeout(10000, () => socket.destroy(new Error('TLS timeout')));
  try {
    await once(socket, 'connect');
    socket.write(Buffer.from('0000000804d2162f', 'hex'));
    await once(socket, 'data');
    const probe = tls.connect({ socket, servername: url.hostname, rejectUnauthorized: false });
    await once(probe, 'secureConnect');
    let cert = probe.getPeerCertificate(true);
    while (cert.issuerCertificate && cert !== cert.issuerCertificate) cert = cert.issuerCertificate;
    if (cert.fingerprint256 !== '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA') {
      throw new Error('Download CA Supabase dan set SUPABASE_CA_FILE');
    }
    return new (require('node:crypto').X509Certificate)(cert.raw).toString();
  } finally { socket.destroy(); }
}

async function run() {
  const url = new URL(process.argv.includes('--direct') ? process.env.DIRECT_URL : process.env.DATABASE_URL);
  const ref = new URL(process.env.SUPABASE_URL).hostname.split('.')[0];
  if (!url.username.endsWith('.' + ref) && url.hostname !== `db.${ref}.supabase.co`) throw new Error('Database project mismatch');
  url.search = '';
  const ca = process.env.SUPABASE_CA_FILE ? fs.readFileSync(process.env.SUPABASE_CA_FILE) : await poolerRoot(url);
  const db = new Client({ connectionString: url.href, ssl: { ca, rejectUnauthorized: true }, connectionTimeoutMillis: 10000 });
  await db.connect();
  try {
    const tables = await db.query("select tablename from pg_tables where schemaname='public'");
    console.log('Public tables:', tables.rows.map(t => t.tablename));
    if (process.argv.includes('--apply')) {
      const files = fs.readdirSync('supabase/migrations').filter(name => /^\d{14}_.*\.sql$/.test(name)).sort();
      const exists = tables.rows.some(row => row.tablename === 'schema_versions');
      if (!exists && tables.rowCount && !process.argv.includes('--adopt-platform')) throw new Error('Requires empty public schema');
      await db.query('create table if not exists public.schema_versions (name text primary key); alter table public.schema_versions enable row level security; revoke all on public.schema_versions from anon,authenticated');
      if (!exists && process.argv.includes('--adopt-platform')) await db.query('insert into public.schema_versions values ($1)', [files[0]]);
      for (const name of files) {
        if ((await db.query('select name from public.schema_versions where name=$1',[name])).rowCount) continue;
        const sql = fs.readFileSync(`supabase/migrations/${name}`, 'utf8');
        await db.query(sql.replace(/commit;\s*$/i, `insert into public.schema_versions values ('${name}'); commit;`));
        console.log('Installed', name);
      }
    }
  } finally { await db.end(); }
}
module.exports = { poolerRoot };
if (require.main===module) run().catch(error => { console.error(error.code, error.message.replace(/postgres\.\w+/g, 'postgres')); process.exitCode = 1; });
