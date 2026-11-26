/**
 * Revenue verification for onboarding [O3]–[O5].
 *
 *   POST { action: 'stripe', key }                       restricted key → MRR
 *   POST { action: 'revenuecat_projects', key }          v2 secret key → projects
 *   POST { action: 'revenuecat', key, project_id }       → MRR
 *   POST { action: 'github_start' }                      → { url } for OAuth
 *   GET  /revenue-verify/github/callback                 → hey100://revenue?…
 *
 * Results are recorded by `admin_record_revenue`, which maps MRR to a band
 * and stores the read-only key for the monthly re-check. Errors come back as
 * `{ error, message }` with copy the app shows inline under the field.
 */

import { userIdFrom } from '../_shared/auth.ts';
import { CORS, admin, env, json } from '../_shared/push.ts';

const APP_REDIRECT = 'hey100://revenue';

class UserError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

function functionUrl(): string {
  return `${env('SUPABASE_URL')}/functions/v1/revenue-verify`;
}

async function record(params: {
  userId: string;
  provider: 'stripe' | 'revenuecat' | 'github';
  mrrCents?: number | null;
  subscriptions?: number | null;
  sales30dCents?: number | null;
  commits90d?: number | null;
  githubLogin?: string | null;
  rcProjectId?: string | null;
  secret?: Record<string, unknown> | null;
}) {
  const { data, error } = await admin().rpc('admin_record_revenue', {
    p_user: params.userId,
    p_provider: params.provider,
    p_mrr_cents: params.mrrCents ?? null,
    p_subscriptions: params.subscriptions ?? null,
    p_commits_90d: params.commits90d ?? null,
    p_github_login: params.githubLogin ?? null,
    p_rc_project_id: params.rcProjectId ?? null,
    p_secret: params.secret ?? null,
    p_sales_30d_cents: params.sales30dCents ?? null,
  });
  if (error) throw new Error(error.message);
  return data as Record<string, unknown>;
}

/* ---------------------------------------------------------------- */
/* Stripe: restricted key with Subscriptions read                    */
/* ---------------------------------------------------------------- */

type StripeSub = {
  id: string;
  discount?: { coupon?: { percent_off?: number | null } | null } | null;
  items?: {
    data?: {
      quantity?: number;
      price?: { unit_amount?: number | null; recurring?: { interval?: string; interval_count?: number } | null };
    }[];
  };
};

function stripeMessage(status: number, body: Record<string, unknown>): UserError {
  const err = (body.error ?? {}) as { message?: string; type?: string };
  const message = err.message ?? '';
  if (status === 401) return new UserError('invalid_key', "Stripe didn't accept that key. Check you copied all of it.");
  if (status === 403 || /permission/i.test(message)) {
    return new UserError('missing_permission', 'This key needs Subscriptions: Read. Edit the key in Stripe, then try again.');
  }
  return new UserError('stripe_error', message || 'Stripe returned an error. Try again in a minute.');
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

type StripeCharge = { id: string; paid?: boolean; status?: string; amount?: number; amount_refunded?: number };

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
    const body = (await res.json().catch(() => ({}))) as { data?: StripeCharge[]; has_more?: boolean };
    const data = body.data ?? [];
    for (const charge of data) {
      if (charge.paid && charge.status === 'succeeded') total += (charge.amount ?? 0) - (charge.amount_refunded ?? 0);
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

async function verifyStripe(userId: string, rawKey: string) {
  const key = rawKey.trim();
  if (/^sk_(live|test)_/.test(key)) {
    throw new UserError('secret_key', "That's a secret key. Create a restricted key (rk_…) with read access instead.");
  }
  if (!/^rk_(live|test)_/.test(key)) {
    throw new UserError('not_restricted', 'Paste a restricted key. It starts with rk_live_.');
  }

  const [subs, sales30dCents] = await Promise.all([stripeSubscriptions(key), stripeSales30d(key)]);
  const mrrCents = Math.round(subs.reduce((sum, sub) => sum + monthlyCents(sub), 0));
  return record({ userId, provider: 'stripe', mrrCents, subscriptions: subs.length, sales30dCents, secret: { key } });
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
    if (res.status === 401) throw new UserError('invalid_key', "RevenueCat didn't accept that key. Use a v2 secret key (sk_…).");
    if (res.status === 403) {
      if (/projects:read/i.test(message)) {
        throw new UserError('missing_permission', 'This key needs Project configuration → Projects: Read.');
      }
      throw new UserError('missing_permission', 'This key needs Charts metrics: Read. Edit the key in RevenueCat, then try again.');
    }
    throw new UserError('revenuecat_error', message || 'RevenueCat returned an error. Try again in a minute.');
  }
  return body;
}

async function revenueCatProjects(key: string) {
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

async function verifyRevenueCat(userId: string, key: string, projectId: string) {
  if (!projectId) throw new UserError('project_required', 'Pick the project to verify.');
  const body = await rcFetch(key, `projects/${encodeURIComponent(projectId)}/metrics/overview?currency=USD`);
  const metrics = (body.metrics as RcMetric[] | undefined) ?? [];
  const mrr = rcValue(metrics, 'mrr', /\bmrr\b|monthly recurring/i);
  const subscriptions = rcValue(metrics, 'active_subscriptions', /active[-_ ]+sub(?!.*trial)/i);
  // RevenueCat's "revenue" is the last 28 days, subscriptions plus one-time purchases.
  const sales = rcValue(metrics, 'revenue', /^(?!mrr)(?!.*recurring).*\brevenue\b/i);
  if (mrr == null) throw new UserError('no_mrr', "RevenueCat didn't return MRR for this project.");

  return record({
    userId,
    provider: 'revenuecat',
    mrrCents: Math.round(mrr * 100),
    subscriptions: subscriptions == null ? null : Math.round(subscriptions),
    sales30dCents: sales == null ? null : Math.round(sales * 100),
    rcProjectId: projectId,
    secret: { key: key.trim(), project_id: projectId },
  });
}

/* ---------------------------------------------------------------- */
/* GitHub: OAuth, commits in the last 90 days → Pre-revenue          */
/* ---------------------------------------------------------------- */

function ghHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'htg.chat',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function githubStart(userId: string) {
  const clientId = env('GITHUB_CLIENT_ID');
  if (!clientId) throw new UserError('not_configured', 'GitHub sign-in is not set up yet.');
  const state = crypto.randomUUID();
  const { error } = await admin().rpc('admin_save_oauth_state', { p_state: state, p_user: userId, p_provider: 'github' });
  if (error) throw new Error(error.message);

  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', `${functionUrl()}/github/callback`);
  url.searchParams.set('scope', 'read:user repo');
  url.searchParams.set('state', state);
  return { url: url.toString(), redirect: APP_REDIRECT };
}

async function commitsLast90Days(token: string, login: string): Promise<number> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const query = `author:${login} committer-date:>=${since}`;
  const res = await fetch(`https://api.github.com/search/commits?q=${encodeURIComponent(query)}&per_page=1`, {
    headers: ghHeaders(token),
  });
  if (!res.ok) return 0;
  const body = (await res.json()) as { total_count?: number };
  return body.total_count ?? 0;
}

function backToApp(params: Record<string, string>) {
  const url = new URL(APP_REDIRECT);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Response(null, { status: 302, headers: { Location: url.toString() } });
}

async function githubCallback(url: URL) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state) return backToApp({ status: 'error', reason: 'cancelled' });

  const { data: row } = await admin().rpc('admin_take_oauth_state', { p_state: state });
  const owner = row as { user_id?: string } | null;
  if (!owner?.user_id) return backToApp({ status: 'error', reason: 'expired' });

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env('GITHUB_CLIENT_ID'),
      client_secret: env('GITHUB_CLIENT_SECRET'),
      code,
      redirect_uri: `${functionUrl()}/github/callback`,
    }),
  });
  const token = ((await tokenRes.json()) as { access_token?: string }).access_token;
  if (!token) return backToApp({ status: 'error', reason: 'token' });

  const me = await fetch('https://api.github.com/user', { headers: ghHeaders(token) });
  const login = me.ok ? ((await me.json()) as { login?: string }).login : undefined;
  if (!login) return backToApp({ status: 'error', reason: 'account' });

  const commits = await commitsLast90Days(token, login);
  const result = await record({
    userId: owner.user_id,
    provider: 'github',
    commits90d: commits,
    githubLogin: login,
    secret: { access_token: token },
  });

  return backToApp({
    status: result.status === 'verified' ? 'ok' : 'error',
    reason: String(result.error ?? ''),
    commits: String(commits),
  });
}

/* ---------------------------------------------------------------- */

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);

  if (req.method === 'GET' && url.pathname.endsWith('/github/callback')) {
    try {
      return await githubCallback(url);
    } catch {
      return backToApp({ status: 'error', reason: 'server' });
    }
  }

  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const userId = await userIdFrom(req);
  if (!userId) return json({ error: 'auth' }, 401);

  const body = (await req.json().catch(() => ({}))) as { action?: string; key?: string; project_id?: string };

  try {
    switch (body.action) {
      case 'stripe':
        return json(await verifyStripe(userId, body.key ?? ''));
      case 'revenuecat_projects':
        return json({ projects: await revenueCatProjects(body.key ?? '') });
      case 'revenuecat':
        return json(await verifyRevenueCat(userId, body.key ?? '', body.project_id ?? ''));
      case 'github_start':
        return json(await githubStart(userId));
      default:
        return json({ error: 'action' }, 400);
    }
  } catch (error) {
    if (error instanceof UserError) return json({ error: error.code, message: error.message }, 422);
    return json({ error: 'server', message: 'Something went wrong. Try again.' }, 500);
  }
});
