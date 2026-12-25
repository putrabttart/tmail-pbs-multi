import { tenantRoute } from '@/lib/server/platform';
import { partnerGetAliasOtp } from '@/lib/server/runtime';
import { handleError, respond } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const alias = searchParams.get('alias') || '';
    const waitSeconds = searchParams.get('waitSeconds') || '0';
    const payload = await partnerGetAliasOtp(request, alias, { waitSeconds });
    return respond(payload);
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
