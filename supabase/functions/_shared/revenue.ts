/**
 * Reads revenue from Stripe, RevenueCat and GitHub with a founder's read-only
 * key. Shared by `revenue-verify` (onboarding, reconnect) and
 * `revenue-recheck` (monthly).
 */

export class UserError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Codes that mean the stored key no longer works, rather than a blip. */
export const KEY_DEAD = new Set(['invalid_key', 'missing_permission', 'no_mrr']);

export type Measured = {
  mrrCents: number;
  subscriptions: number | null;
  sales30dCents: number | null;
};

/* ---------------------------------------------------------------- */
/* Stripe: restricted key with Subscriptions read                    */
/* ---------------------------------------------------------------- */

type StripeSub = {
  id: string;
  discount?: { coupon?: { percent_off?: number | null } | null } | null;
  items?: {
    data?: {
      quantity?: number;
      price?: {
        unit_amount?: number | null;
        recurring?: { interval?: string; interval_count?: number } | null;
      };
    }[];
  };
};

function stripeMessage(status: number, body: Record<string, unknown>): UserError {
  const err = (body.error ?? {}) as { message?: string; type?: string };
  const message = err.message ?? '';
  if (status === 401)
    return new UserError(
      'invalid_key',
      "Stripe didn't accept that key. Check you copied all of it.",
    );
  if (status === 403 || /permission/i.test(message)) {
    return new UserError(
      'missing_permission',
      'This key needs Subscriptions: Read. Edit the key in Stripe, then try again.',
    );
  }
  return new UserError(
    'stripe_error',
    message || 'Stripe returned an error. Try again in a minute.',
  );
}

async function stripeSubscriptions(key: string): Promise<StripeSub[]> {
  const rows: StripeSub[] = [];
  let startingAfter = '';
  for (let page = 0; page < 20; page += 1) {
    const url = new URL('https://api.stripe.com/v1/subscriptions');
    url.searchParams.set('status', 'active');
    url.searchParams.set('limit', '100');
    if (startingAfter) url.searchParams.set('starting_after', startingAfter);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw stripeMessage(res.status, body);
    const data = (body.data as StripeSub[] | undefined) ?? [];
    rows.push(...data);
    if (!body.has_more || !data.length) break;
    startingAfter = data[data.length - 1].id;
  }
  return rows;
}

type StripeCharge = {
  id: string;
  paid?: boolean;
  status?: string;
  amount?: number;
  amount_refunded?: number;
};

/**
 * Successful charges in the last 30 days, net of refunds (subscriptions and
 * one-time sales). Charges: Read is optional on the key, so a permission
 * error means "no sales line", not a failed verification.
 */
async function stripeSales30d(key: string): Promise<number | null> {
  const since = Math.floor(Date.now() / 1000) - 30 * 86400;
  let total = 0;
  let startingAfter = '';
  for (let page = 0; page < 50; page += 1) {
    const url = new URL('https://api.stripe.com/v1/charges');
    url.searchParams.set('created[gte]', String(since));
    url.searchParams.set('limit', '100');
    if (startingAfter) url.searchParams.set('starting_after', startingAfter);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as {
      data?: StripeCharge[];
      has_more?: boolean;
    };
    const data = body.data ?? [];
    for (const charge of data) {
      if (charge.paid && charge.status === 'succeeded')
        total += (charge.amount ?? 0) - (charge.amount_refunded ?? 0);
    }
    if (!body.has_more || !data.length) break;
    startingAfter = data[data.length - 1].id;
  }
  return total;
}

function monthlyCents(sub: StripeSub): number {
  let total = 0;
  for (const item of sub.items?.data ?? []) {
    const amount = (item.price?.unit_amount ?? 0) * (item.quantity ?? 1);
    const interval = item.price?.recurring?.interval ?? 'month';
    const count = item.price?.recurring?.interval_count ?? 1;
    if (interval === 'year') total += amount / (12 * count);
    else if (interval === 'week') total += (amount * 52) / (12 * count);
    else if (interval === 'day') total += (amount * 365) / (12 * count);
    else total += amount / count;
  }
  const percentOff = sub.discount?.coupon?.percent_off ?? 0;
  return total * (1 - percentOff / 100);
}

export function checkStripeKey(rawKey: string): string {
  const key = rawKey.trim();
  if (/^sk_(live|test)_/.test(key)) {
    throw new UserError(
      'secret_key',
      "That's a secret key. Create a restricted key (rk_…) with read access instead.",
    );
  }
  if (!/^rk_(live|test)_/.test(key)) {
    throw new UserError('not_restricted', 'Paste a restricted key. It starts with rk_live_.');
  }
  return key;
}

export async function measureStripe(key: string): Promise<Measured> {
  const [subs, sales30dCents] = await Promise.all([stripeSubscriptions(key), stripeSales30d(key)]);
  return {
    mrrCents: Math.round(subs.reduce((sum, sub) => sum + monthlyCents(sub), 0)),
    subscriptions: subs.length,
    sales30dCents,
  };
}

/* ---------------------------------------------------------------- */
/* RevenueCat: v2 secret key + project                               */
/* ---------------------------------------------------------------- */

async function rcFetch(key: string, path: string) {
  const res = await fetch(`https://api.revenuecat.com/v2/${path}`, {
    headers: { Authorization: `Bearer ${key.trim()}`, Accept: 'application/json' },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message = String(body.message ?? '');
    if (res.status === 401)
      throw new UserError(
        'invalid_key',
        "RevenueCat didn't accept that key. Use a v2 secret key (sk_…).",
      );
    if (res.status === 403) {
      if (/projects:read/i.test(message)) {
        throw new UserError(
          'missing_permission',
          'This key needs Project configuration → Projects: Read.',
        );
      }
      throw new UserError(
        'missing_permission',
        'This key needs Charts metrics: Read. Edit the key in RevenueCat, then try again.',
      );
    }
    throw new UserError(
      'revenuecat_error',
      message || 'RevenueCat returned an error. Try again in a minute.',
    );
  }
  return body;
}

export async function revenueCatProjects(key: string) {
  const body = await rcFetch(key, 'projects');
  const items = (body.items as { id: string; name?: string }[] | undefined) ?? [];
  return items.map((item) => ({ id: item.id, name: item.name ?? item.id }));
}

type RcMetric = { id?: string; name?: string; value?: number };

function rcValue(metrics: RcMetric[], id: string, fallback: RegExp): number | null {
  const exact = metrics.find((item) => item.id === id);
  if (typeof exact?.value === 'number') return exact.value;
  const fuzzy = metrics.find((item) => fallback.test(`${item.id ?? ''} ${item.name ?? ''}`));
  return typeof fuzzy?.value === 'number' ? fuzzy.value : null;
}

export async function measureRevenueCat(key: string, projectId: string): Promise<Measured> {
  if (!projectId) throw new UserError('project_required', 'Pick the project to verify.');
  const body = await rcFetch(
    key,
    `projects/${encodeURIComponent(projectId)}/metrics/overview?currency=USD`,
  );
  const metrics = (body.metrics as RcMetric[] | undefined) ?? [];
  const mrr = rcValue(metrics, 'mrr', /\bmrr\b|monthly recurring/i);
  const subscriptions = rcValue(metrics, 'active_subscriptions', /active[-_ ]+sub(?!.*trial)/i);
  // RevenueCat's "revenue" is the last 28 days, subscriptions plus one-time purchases.
  const sales = rcValue(metrics, 'revenue', /^(?!mrr)(?!.*recurring).*\brevenue\b/i);
  if (mrr == null) throw new UserError('no_mrr', "RevenueCat didn't return MRR for this project.");
  return {
    mrrCents: Math.round(mrr * 100),
    subscriptions: subscriptions == null ? null : Math.round(subscriptions),
    sales30dCents: sales == null ? null : Math.round(sales * 100),
  };
}

/* ---------------------------------------------------------------- */
/* GitHub: commits in the last 90 days                               */
/* ---------------------------------------------------------------- */

export function ghHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'htg.chat',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/** Null when the token was revoked. */
export async function commitsLast90Days(token: string, login: string): Promise<number | null> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const query = `author:${login} committer-date:>=${since}`;
  const res = await fetch(
    `https://api.github.com/search/commits?q=${encodeURIComponent(query)}&per_page=1`,
    {
      headers: ghHeaders(token),
    },
  );
  if (res.status === 401) return null;
  if (!res.ok) return 0;
  const body = (await res.json()) as { total_count?: number };
  return body.total_count ?? 0;
}
