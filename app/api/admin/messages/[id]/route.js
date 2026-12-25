import { tenantRoute } from '@/lib/server/platform';
import { getMessageDetail, requireAdmin } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request, { params }) {
  try {
    await requireAdmin(request);
    const payload = await getMessageDetail(params.id);
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
