import { headers } from 'next/headers';
import { base,hostOf } from '@/lib/server/platform';
import { website } from '@/lib/server/hosts';
import Portal from '@tmail/platform';
import Inbox from '@tmail/inbox';
import Landing from '@/apps/platform/Landing';
import { packages,paymentSettings } from '@/lib/server/billing';

export default async function Home() {
  const host=hostOf(await headers());
  if (host===base) return <Landing domain={base} offers={await packages()} paymentsReady={(await paymentSettings()).available}/>;
  if (host===`console.${base}`) return <Portal domain={base} consoleMode/>;
  await website();
  return <Inbox/>;
}
