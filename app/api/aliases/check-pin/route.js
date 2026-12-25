import { tenantRoute } from '@/lib/server/platform';
import { checkAliasRequiresPin } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const alias = searchParams.get('alias') || '';
    const payload = await checkAliasRequiresPin(alias);
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
