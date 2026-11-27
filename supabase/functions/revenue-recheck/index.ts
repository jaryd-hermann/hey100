/**
 * Monthly revenue re-check (plan §6.5). Called daily by the web cron
 * (`/api/cron/revenue-recheck`) with the service-role key; each run checks
 * connections whose last check is older than `revenue_recheck_days`.
 *
 * `admin_recheck_revenue` decides the outcome: band up moves now, band down
 * after two checks below, a dead key starts the disconnect grace. Provider
 * outages are skipped and retried on the next run.
 */

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

import { CORS, env, json } from '../_shared/push.ts';
import {
  KEY_DEAD,
  UserError,
  commitsLast90Days,
  measureRevenueCat,
  measureStripe,
} from '../_shared/revenue.ts';

type Due = {
  user_id: string;
  provider: 'stripe' | 'revenuecat' | 'github';
  rc_project_id: string | null;
  github_login: string | null;
  secret: { key?: string; project_id?: string; access_token?: string };
};

type Outcome = Record<string, unknown> & { result?: string };

async function recheck(db: SupabaseClient, row: Due): Promise<Outcome> {
  const save = async (params: Record<string, unknown>) => {
    const { data, error } = await db.rpc('admin_recheck_revenue', {
      p_user: row.user_id,
      ...params,
    });
    if (error) throw new Error(error.message);
    return data as Outcome;
  };

  try {
    if (row.provider === 'github') {
      const commits =
        row.secret.access_token && row.github_login
          ? await commitsLast90Days(row.secret.access_token, row.github_login)
          : null;
      if (commits == null) return save({ p_error: 'invalid_key' });
      return save({ p_commits_90d: commits });
    }

    const measured =
      row.provider === 'stripe'
        ? await measureStripe(row.secret.key ?? '')
        : await measureRevenueCat(
            row.secret.key ?? '',
            row.secret.project_id ?? row.rc_project_id ?? '',
          );
    return save({
      p_mrr_cents: measured.mrrCents,
      p_subscriptions: measured.subscriptions,
      p_sales_30d_cents: measured.sales30dCents,
    });
  } catch (error) {
    if (error instanceof UserError && KEY_DEAD.has(error.code))
      return save({ p_error: error.code });
    return { result: 'retry', error: error instanceof Error ? error.message : String(error) };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'auth' }, 401);
  // The caller's own key runs the RPCs, and only the service role may: that is the auth check.
  const db = createClient(env('SUPABASE_URL'), token, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const limit = Math.min(Number(new URL(req.url).searchParams.get('limit')) || 40, 200);
  const { data, error } = await db.rpc('admin_due_rechecks', { p_limit: limit });
  if (error) return json({ error: 'auth' }, 401);

  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as Due[]) {
    const outcome = await recheck(db, row).catch(
      (e) => ({ result: 'error', error: String(e) }) as Outcome,
    );
    const key = outcome.result ?? 'unknown';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return json({ checked: (data ?? []).length, ...counts });
});
