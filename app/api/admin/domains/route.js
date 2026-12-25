import { tenantRoute } from '@/lib/server/platform';
import { addDomain, adminDomains, requireAdmin } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    await requireAdmin(request);
    const payload = await adminDomains();
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

async function handlePOST(request) {
  try {
    await requireAdmin(request);
    const body = await request.json();
    const payload = await addDomain(body);
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
export const POST = tenantRoute(handlePOST);
