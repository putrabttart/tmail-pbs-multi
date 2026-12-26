import { website } from '@/lib/server/hosts';
import Inbox from '@tmail/inbox';

export default async function Alias({params}) {
  await website();
  return <Inbox initialAlias={(await params).alias}/>;
}
