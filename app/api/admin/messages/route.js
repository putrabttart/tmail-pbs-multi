import { tenantRoute } from '@/lib/server/platform';
import { listMessages, requireAdmin } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    await requireAdmin(request);
    const { searchParams } = new URL(request.url);
    const alias = searchParams.get('alias') || '';
    const payload = await listMessages(alias, { bypassFilter: true });
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
