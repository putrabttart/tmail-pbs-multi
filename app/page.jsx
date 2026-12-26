import { headers } from 'next/headers';
import { base,hostOf } from '@/lib/server/platform';
import { website } from '@/lib/server/hosts';
import Portal from '@tmail/platform';
import Inbox from '@tmail/inbox';
import Landing from '@/apps/platform/Landing';

export default async function Home() {
  const host=hostOf(headers());
  if (host===base) return <Landing domain={base} paymentsReady={!!(process.env.TOKOPAY_MERCHANT_ID && process.env.TOKOPAY_SECRET)}/>;
  if (host===`console.${base}`) return <Portal domain={base} consoleMode/>;
  await website();
  return <Inbox/>;
}
