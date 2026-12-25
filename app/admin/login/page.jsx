import { website } from '@/lib/server/hosts';
import { origin } from '@/lib/server/platform';
import Exchange from '@/apps/customer/Exchange';

export default async function Login() {
  await website(true);
  return <Exchange login={origin()+'/login'}/>;
}
