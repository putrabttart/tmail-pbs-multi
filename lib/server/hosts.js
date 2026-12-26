import { headers } from 'next/headers';
import { notFound,redirect } from 'next/navigation';
import { base, hostOf, resolveSite, origin, siteHost } from './platform';

export async function website(admin=false) {
  const host = hostOf(await headers());
  if (host===base || host===`console.${base}`) redirect('/login');
  let site;
  try { site = await resolveSite(host,{admin}); } catch(e) {
    if ([403,404].includes(e.status)) notFound();
    throw e;
  }
  if (admin && host!==siteHost(site)) redirect(`${origin(siteHost(site))}/admin`);
  return site;
}
