import { tenantRoute } from '@/lib/server/platform';
import { registerAlias } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(request) {
  try {
    const body = await request.json();
    const payload = await registerAlias(body.address || '');
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const POST = tenantRoute(handlePOST);
