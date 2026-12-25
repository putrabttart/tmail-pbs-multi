import { headers } from 'next/headers';
import { base,hostOf } from '@/lib/server/platform';
import { website } from '@/lib/server/hosts';
import Portal from '@tmail/platform';
import Inbox from '@tmail/inbox';

export default async function Home() {
  const host=hostOf(headers());
  if (host===base || host===`console.${base}`) return <Portal domain={base} consoleMode={host!==base}/>;
  await website();
  return <Inbox/>;
}
