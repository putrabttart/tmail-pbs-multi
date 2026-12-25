import { tenantRoute } from '@/lib/server/platform';
import { adminCreateApiKey, adminListApiKeys, requireAdmin } from '@/lib/server/runtime';
import { handleError, respond } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    await requireAdmin(request);
    const payload = await adminListApiKeys();
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

async function handlePOST(request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const payload = await adminCreateApiKey(body || {});
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
export const POST = tenantRoute(handlePOST);
