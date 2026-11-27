import { FunctionsHttpError } from '@supabase/supabase-js';

import { captureEvent } from '@/lib/analytics';
import { getSupabase } from '@/lib/supabase';

export type Provider = 'stripe' | 'revenuecat' | 'github';

export type VerifyResult = {
  status: 'verified' | 'failed';
  provider: Provider;
  band_id: string | null;
  band_label: string | null;
  mrr_cents: number | null;
  subscriptions: number | null;
  sales_30d_cents: number | null;
  commits_90d: number | null;
  error: string | null;
};

/** Carries the copy the server wrote for showing inline under the field. */
export class RevenueError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const db = getSupabase();
  if (!db) throw new RevenueError('offline', 'Not connected. Try again.');
  const { data, error } = await db.functions.invoke('revenue-verify', { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = (await error.context.json().catch(() => null)) as {
        error?: string;
        message?: string;
      } | null;
      throw new RevenueError(
        payload?.error ?? 'server',
        payload?.message ?? 'Something went wrong. Try again.',
      );
    }
    throw new RevenueError('network', 'Could not reach the server. Check your connection.');
  }
  return data as T;
}

/** Funnel: verification result per provider (no amounts). */
function tracked(provider: string, promise: Promise<VerifyResult>): Promise<VerifyResult> {
  return promise.then(
    (result) => {
      captureEvent('revenue_verified', {
        provider,
        band: result.band_id ?? null,
        status: result.status,
      });
      return result;
    },
    (error: unknown) => {
      captureEvent('revenue_verify_failed', {
        provider,
        error: error instanceof RevenueError ? error.code : 'unknown',
      });
      throw error;
    },
  );
}

export const verifyStripe = (key: string) =>
  tracked('stripe', call<VerifyResult>({ action: 'stripe', key: key.trim() }));

export const revenueCatProjects = async (key: string) =>
  (
    await call<{ projects: { id: string; name: string }[] }>({
      action: 'revenuecat_projects',
      key: key.trim(),
    })
  ).projects;

export const verifyRevenueCat = (key: string, projectId: string) =>
  tracked(
    'revenuecat',
    call<VerifyResult>({ action: 'revenuecat', key: key.trim(), project_id: projectId }),
  );

export const startGitHub = () =>
  call<{ url: string; redirect: string }>({ action: 'github_start' });

/** Why the GitHub callback sent the user back without verifying. */
export function githubReason(reason: string | null, commits: string | null): string {
  switch (reason) {
    case 'not_enough_commits':
      return `We found ${commits ?? '0'} commits in the last 90 days. Pre-revenue needs at least 5.`;
    case 'cancelled':
      return 'GitHub sign-in was cancelled.';
    case 'expired':
      return 'That sign-in took too long. Try again.';
    default:
      return 'GitHub verification failed. Try again.';
  }
}

/** Monthly revenue as XP: combined group revenue and the revenue behind answers, e.g. "$3,690/m". */
export function formatXp(cents: number | null | undefined): string {
  return `${formatMrr(cents)}/m`;
}

export function formatMrr(cents: number | null | undefined): string {
  const dollars = Math.round((cents ?? 0) / 100);
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (dollars >= 10_000) return `$${(dollars / 1000).toFixed(dollars >= 100_000 ? 0 : 1)}k`;
  return `$${dollars.toLocaleString('en-US')}`;
}
