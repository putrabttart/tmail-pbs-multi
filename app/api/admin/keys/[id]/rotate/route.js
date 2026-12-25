import { tenantRoute } from '@/lib/server/platform';
import { adminRotateApiKey, requireAdmin } from '@/lib/server/runtime';
import { handleError, respond } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(request, { params }) {
  try {
    await requireAdmin(request);
    const payload = await adminRotateApiKey(params.id);
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const POST = tenantRoute(handlePOST);
