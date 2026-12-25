import { website } from '@/lib/server/hosts';
import Dashboard from '@tmail/customer';

export default async function Admin() {
  await website(true);
  return <Dashboard/>;
}
