import { tenantRoute } from '@/lib/server/platform';
import { getUiTheme } from '@/lib/server/runtime';
import { respond, handleError } from '@/lib/server/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request) {
  try {
    const theme = await getUiTheme();
    return respond({ theme });
  } catch (err) {
    return handleError(err);
  }
}

export const GET = tenantRoute(handleGET);
