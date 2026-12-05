/**
 * RevenueCat → profiles.plan. The client cannot write plan; this is what
 * opens a group after a purchase and closes it when a subscription lapses.
 *
 * With REVENUECAT_SECRET_KEY set, every event re-reads the customer from
 * RevenueCat, so upgrades, downgrades and transfers always land on the
 * highest live entitlement. Without it, the event's own entitlements decide.
 *
 * Auth is REVENUECAT_WEBHOOK_SECRET in the Authorization header.
 */

import { higher, planFromId, setPlan, syncPlanFromRevenueCat, type Plan } from '../_shared/plan.ts';
import { admin, CORS, env, json } from '../_shared/push.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GRANT = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'NON_RENEWING_PURCHASE',
  'SUBSCRIPTION_EXTENDED',
  'TEMPORARY_ENTITLEMENT_GRANT',
]);

const REVOKE = new Set(['EXPIRATION', 'REFUND']);

type Event = {
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  expiration_at_ms?: number | null;
  entitlement_ids?: string[] | null;
  entitlement_id?: string | null;
  product_id?: string;
  new_product_id?: string;
  transferred_from?: string[];
  transferred_to?: string[];
  event_timestamp_ms?: number;
  period_type?: string;
};

/** Bounties (D48) pay after the first full-price renewal and void on refund or expiry. */
const BOUNTY_EVENTS = new Set(['RENEWAL', 'REFUND', 'EXPIRATION', 'CANCELLATION']);

async function recordForBounties(userId: string, type: string, event: Event): Promise<void> {
  const at = event.event_timestamp_ms ? new Date(event.event_timestamp_ms).toISOString() : null;
  // A renewal still at the intro or trial price doesn't make a bounty payable.
  const discounted = event.period_type === 'INTRO' || event.period_type === 'TRIAL';
  const { error } = await admin().rpc('admin_record_subscription_event', {
    p_user: userId,
    p_type: type === 'RENEWAL' && discounted ? 'RENEWAL_INTRO' : type,
    p_product: event.product_id ?? null,
    p_at: at,
  });
  if (error) console.error('[revenuecat] bounty event', error.message);
}

function authorized(req: Request): boolean {
  const secret = env('REVENUECAT_WEBHOOK_SECRET');
  if (!secret) return false;
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  return token === secret;
}

function asUserId(value: string | undefined): string | null {
  return value && UUID.test(value) ? value : null;
}

function planFromEvent(event: Event): Plan {
  const ids = [...(event.entitlement_ids ?? []), event.entitlement_id, event.new_product_id, event.product_id];
  return ids.reduce<Plan>((best, id) => higher(best, planFromId(id)), 'none');
}

async function applyFromEvent(userId: string, type: string, event: Event): Promise<Plan | null> {
  const expires = event.expiration_at_ms && event.expiration_at_ms > 0 ? new Date(event.expiration_at_ms).toISOString() : null;
  if (REVOKE.has(type)) return setPlan(userId, 'none', null);
  if (GRANT.has(type)) {
    const plan = planFromEvent(event);
    if (plan !== 'none') return setPlan(userId, plan, expires);
  }
  return null;
}

async function sync(userId: string, type: string, event: Event): Promise<Plan | null> {
  const synced = await syncPlanFromRevenueCat(userId);
  return synced ?? applyFromEvent(userId, type, event);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!authorized(req)) return json({ error: 'unauthorized' }, 401);

  let event: Event;
  try {
    event = ((await req.json()) as { event?: Event }).event ?? {};
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  const type = event.type ?? '';
  console.log('[revenuecat]', type, event.app_user_id, event.product_id, event.entitlement_ids ?? event.entitlement_id);

  try {
    if (type === 'TRANSFER') {
      const users = [...(event.transferred_from ?? []), ...(event.transferred_to ?? [])]
        .map(asUserId)
        .filter((id): id is string => !!id);
      for (const id of users) {
        const synced = await syncPlanFromRevenueCat(id);
        if (synced === null) {
          await setPlan(id, (event.transferred_to ?? []).includes(id) ? planFromEvent(event) : 'none', null);
        }
      }
      return json({ ok: true, type });
    }

    const userId = asUserId(event.app_user_id) ?? asUserId(event.original_app_user_id);
    if (!userId) return json({ ok: true, skipped: 'anonymous' });

    const plan = await sync(userId, type, event);
    if (BOUNTY_EVENTS.has(type)) await recordForBounties(userId, type, event);
    return json({ ok: true, type, plan });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'update_failed' }, 500);
  }
});
