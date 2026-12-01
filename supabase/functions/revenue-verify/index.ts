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
import {
  UserError,
  checkStripeKey,
  commitsLast90Days,
  ghHeaders,
  measureRevenueCat,
  measureStripe,
  revenueCatProjects,
} from '../_shared/revenue.ts';

const APP_REDIRECT = 'hey100://revenue';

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

function sameKey(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** App Review can't connect real revenue. While REVIEW_STRIPE_KEY is set, that
 *  key verifies at a fixed $7.2k with nothing stored, so the monthly re-check
 *  skips it. Unset the secret to turn this off. */
async function verifyReviewFixture(userId: string) {
  const { data } = await admin().auth.admin.getUserById(userId);
  await admin().auth.admin.updateUserById(userId, {
    user_metadata: { ...data.user?.user_metadata, review_fixture: true },
  });
  return record({ userId, provider: 'stripe', mrrCents: 720000, subscriptions: 96, sales30dCents: 760000 });
}

async function verifyStripe(userId: string, rawKey: string) {
  const reviewKey = env('REVIEW_STRIPE_KEY');
  if (reviewKey && sameKey(rawKey.trim(), reviewKey)) return verifyReviewFixture(userId);
  const key = checkStripeKey(rawKey);
  const measured = await measureStripe(key);
  return record({ userId, provider: 'stripe', ...measured, secret: { key } });
}

async function verifyRevenueCat(userId: string, key: string, projectId: string) {
  const measured = await measureRevenueCat(key, projectId);
  return record({
    userId,
    provider: 'revenuecat',
    ...measured,
    rcProjectId: projectId,
    secret: { key: key.trim(), project_id: projectId },
  });
}

/* ---------------------------------------------------------------- */
/* GitHub: OAuth, commits in the last 90 days → Pre-revenue          */
/* ---------------------------------------------------------------- */

async function githubStart(userId: string) {
  const clientId = env('GITHUB_CLIENT_ID');
  if (!clientId) throw new UserError('not_configured', 'GitHub sign-in is not set up yet.');
  const state = crypto.randomUUID();
  const { error } = await admin().rpc('admin_save_oauth_state', {
    p_state: state,
    p_user: userId,
    p_provider: 'github',
  });
  if (error) throw new Error(error.message);

  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', `${functionUrl()}/github/callback`);
  url.searchParams.set('scope', 'read:user repo');
  url.searchParams.set('state', state);
  return { url: url.toString(), redirect: APP_REDIRECT };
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

  const commits = (await commitsLast90Days(token, login)) ?? 0;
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

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    key?: string;
    project_id?: string;
  };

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
