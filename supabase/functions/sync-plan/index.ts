/**
 * Signed-in client → RevenueCat REST → profiles.plan.
 *
 * The webhook is the normal path, but a purchase must not depend on it
 * arriving. The phone calls this after a purchase or restore; the answer comes
 * from RevenueCat, never from the request, so a client cannot grant itself a plan.
 *
 * Needs REVENUECAT_SECRET_KEY (v1 secret key), or a v2 secret key plus
 * REVENUECAT_PROJECT_ID. See _shared/plan.ts.
 */

import { userIdFrom } from '../_shared/auth.ts';
import { syncPlanFromRevenueCat } from '../_shared/plan.ts';
import { CORS, json } from '../_shared/push.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const userId = await userIdFrom(req);
  if (!userId) return json({ error: 'auth' }, 401);

  try {
    const plan = await syncPlanFromRevenueCat(userId);
    if (plan === null) return json({ error: 'revenuecat_unconfigured' }, 500);
    return json({ plan });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'sync_failed' }, 502);
  }
});
