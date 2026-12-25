const { loadEnvConfig } = require('@next/env');
loadEnvConfig(process.cwd());

async function check() {
  const { CF_ACCOUNT_ID: account, CF_API_TOKEN: token } = process.env;
  if (!/^[0-9a-f]{32}$/i.test(account || '') || !token) {
    throw new Error('Periksa CF_ACCOUNT_ID (32 digit heksadesimal) dan CF_API_TOKEN.');
  }
  const verify = process.argv.includes('--user') ? '/user/tokens/verify' : `/accounts/${account}/tokens/verify`;
  for (const path of [verify, `/zones?account.id=${account}&per_page=1`]) {
    const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => null);
    const label = path === verify ? 'Token' : 'Daftar zona';
    if (!response.ok || !data?.success) {
      throw new Error(`${label}: HTTP ${response.status}, kode Cloudflare ${data?.errors?.[0]?.code || '-'}`);
    }
    if (path === verify && data.result?.status !== 'active') throw new Error('Token belum aktif.');
    if (path !== verify && !Array.isArray(data.result)) throw new Error('Respons zona tidak valid.');
    console.log(`${label}: OK`);
  }
}

check().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
