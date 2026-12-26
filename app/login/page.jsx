import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { base,hostOf,origin } from '@/lib/server/platform';
import Portal from '@tmail/platform';

export default async function Login() {
  const host=hostOf(await headers());
  if (host!==base && host!==`console.${base}`) redirect(origin()+'/login');
  return <Portal domain={base} consoleMode={host!==base}/>;
}
