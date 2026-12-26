import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { base,hostOf,origin } from '@/lib/server/platform';
import Portal from '@tmail/platform';
import { packages,paymentSettings } from '@/lib/server/billing';

export default async function Register() {
  if (hostOf(await headers())!==base) redirect(origin()+'/register');
  return <Portal domain={base} signup offers={await packages()} paymentsReady={(await paymentSettings()).available}/>;
}
