import { tenantRoute } from '@/lib/server/platform';
import { getMessageDetail } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request, { params }) {
  try {
    const payload = await getMessageDetail(params.id, {alias:_request.headers.get('x-inbox-alias'),pin:_request.headers.get('x-inbox-pin')});
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
