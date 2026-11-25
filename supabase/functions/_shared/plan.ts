import { admin, env } from './push.ts';

export type Plan = 'none' | 'member' | 'pro' | 'ultimate';

const RANK: Record<Plan, number> = { none: 0, member: 1, pro: 2, ultimate: 3 };
const PAID: Exclude<Plan, 'none'>[] = ['ultimate', 'pro', 'member'];

/** Entitlement ids in RevenueCat; products are `htg_{plan}_monthly`. */
export function planFromId(id: string | null | undefined): Plan {
  const value = (id ?? '').toLowerCase();
  return PAID.find((plan) => value === plan || value.startsWith(`htg_${plan}_`)) ?? 'none';
}

export function higher(a: Plan, b: Plan): Plan {
  return RANK[a] >= RANK[b] ? a : b;
}

type Grant = { expires_date?: string | null; grace_period_expires_date?: string | null; refunded_at?: string | null };
type Subscriber = { entitlements?: Record<string, Grant>; subscriptions?: Record<string, Grant> };

/** Null expiry is lifetime; otherwise the later of expiry and billing grace. */
function liveUntil(grant: Grant, now: number): { live: boolean; until: string | null } {
  if (grant.refunded_at) return { live: false, until: null };
  if (!grant.expires_date) return { live: true, until: null };
  const ends = [grant.expires_date, grant.grace_period_expires_date]
    .filter((value): value is string => !!value)
    .map((value) => Date.parse(value))
    .filter((ms) => Number.isFinite(ms));
  const last = Math.max(...ends);
  return { live: last > now, until: new Date(last).toISOString() };
}

/** Highest live plan across entitlements and, as a fallback, product ids. */
export function planFromSubscriber(subscriber: Subscriber): { plan: Plan; until: string | null } {
  const now = Date.now();
  let best: { plan: Plan; until: string | null } = { plan: 'none', until: null };

  const grants = [
    ...Object.entries(subscriber.entitlements ?? {}),
    ...Object.entries(subscriber.subscriptions ?? {}),
  ];
  for (const [id, grant] of grants) {
    const plan = planFromId(id);
    if (plan === 'none') continue;
    const { live, until } = liveUntil(grant, now);
    if (!live) continue;
    if (RANK[plan] > RANK[best.plan] || (plan === best.plan && (until === null || (best.until && until > best.until)))) {
      best = { plan, until };
    }
  }
  return best;
}

export async function setPlan(userId: string, plan: Plan, until: string | null): Promise<Plan | null> {
  const { data, error } = await admin().rpc('admin_set_plan', { p_user: userId, p_plan: plan, p_expires: until });
  if (error) throw new Error(error.message);
  return data as Plan | null;
}

async function readV1(key: string, userId: string) {
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`revenuecat_${res.status}`);
  const { subscriber } = (await res.json()) as { subscriber?: Subscriber };
  return planFromSubscriber(subscriber ?? {});
}

/** v2 returns internal entitlement ids, so they are mapped back to lookup keys (member/pro/ultimate). */
async function readV2(key: string, projectId: string, userId: string) {
  const base = `https://api.revenuecat.com/v2/projects/${encodeURIComponent(projectId)}`;
  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  const [active, entitlements] = await Promise.all([
    fetch(`${base}/customers/${encodeURIComponent(userId)}/active_entitlements`, { headers }),
    fetch(`${base}/entitlements?limit=100`, { headers }),
  ]);
  if (active.status === 404) return { plan: 'none' as Plan, until: null };
  if (!active.ok) throw new Error(`revenuecat_${active.status}`);
  if (!entitlements.ok) throw new Error(`revenuecat_${entitlements.status}`);

  const lookup = new Map(
    (((await entitlements.json()) as { items?: { id: string; lookup_key: string }[] }).items ?? []).map((e) => [e.id, e.lookup_key]),
  );
  const items = ((await active.json()) as { items?: { entitlement_id: string; expires_at?: number | null }[] }).items ?? [];

  let best: { plan: Plan; until: string | null } = { plan: 'none', until: null };
  for (const item of items) {
    const plan = planFromId(lookup.get(item.entitlement_id));
    if (RANK[plan] > RANK[best.plan]) best = { plan, until: item.expires_at ? new Date(item.expires_at).toISOString() : null };
  }
  return best;
}

/**
 * Reads the customer from RevenueCat and writes the plan. Null when the key is missing.
 * With REVENUECAT_PROJECT_ID set the key is a v2 secret key; without it, a v1 secret key.
 */
export async function syncPlanFromRevenueCat(userId: string): Promise<Plan | null> {
  const key = env('REVENUECAT_SECRET_KEY');
  if (!key) return null;
  const projectId = env('REVENUECAT_PROJECT_ID');
  const { plan, until } = projectId ? await readV2(key, projectId, userId) : await readV1(key, userId);
  return setPlan(userId, plan, until);
}
