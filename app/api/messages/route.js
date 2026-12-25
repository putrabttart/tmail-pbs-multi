import { tenantRoute } from '@/lib/server/platform';
import { listMessages } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const alias = searchParams.get('alias') || '';
    const pin = request.headers.get('x-inbox-pin') || searchParams.get('pin') || '';
    const payload = await listMessages(alias, { pin });
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
