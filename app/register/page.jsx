import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { base,hostOf,origin } from '@/lib/server/platform';
import Portal from '@tmail/platform';

export default function Register() {
  if (hostOf(headers())!==base) redirect(origin()+'/register');
  return <Portal domain={base} signup paymentsReady={!!(process.env.TOKOPAY_MERCHANT_ID && process.env.TOKOPAY_SECRET)}/>;
}
