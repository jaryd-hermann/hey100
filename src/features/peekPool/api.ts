import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';

import { WEB } from '@/lib/links';
import { getSupabase, type Db } from '@/lib/supabase';

export const PEEK_POOL_TERMS_URL = `${WEB}/terms#peek-pool`;

export type PoolDay = { date: string; peeks: number; eavesdrops: number };
export type PoolBand = { band_id: string; label: string; pct: number };

export type PeekPoolMe = {
  eligible: boolean;
  eligible_since: string | null;
  plan: string | null;
  pro_or_ultimate: boolean;
  answers: number;
  answers_needed: number;
  renewed: boolean;
  renews_at: string | null;
  reads: number;
  units: number;
  eligible_units: number;
  amount_cents: number;
  /** Units that landed while you weren't eligible, at this month's unit value. */
  could_cents: number;
  share_pct: number;
  unit_cents: number;
};

/** `peek_pool_me`: one of your groups' pool this month. Band labels only, never who peeked. */
export type PeekPool = {
  /** Server switch (`peek_pool_enabled`); admins always see it. */
  enabled: boolean;
  groups: { group_id: string; label: string }[];
  group: { group_id: string; label: string; members: number; xp_cents: number } | null;
  month: string;
  pays_out: string;
  pct: number;
  gross_cents: number;
  group_cents: number;
  htg_cents: number;
  boost_cents: number;
  pool_cents: number;
  reads: number;
  peekers: number;
  eavesdrop_reads: number;
  units: number;
  eligible_units: number;
  me: PeekPoolMe;
  chart: PoolDay[];
  bands: PoolBand[];
};

export type PoolAnswer = {
  message_id: string;
  question: string;
  date: string;
  body: string;
  reads: number;
  eavesdrops: number;
  units: number;
  eligible_units: number;
  amount_cents: number;
  could_cents: number;
};

export type PoolAnswers = {
  month: string;
  closed: boolean;
  amount_cents: number;
  could_cents: number;
  units: number;
  eligible_units: number;
  answers: PoolAnswer[];
};

export type PoolHistoryItem = {
  kind: 'peek' | 'eavesdrop';
  at: string;
  band_label: string | null;
  eavesdrop: boolean;
  question: string | null;
  mine: boolean;
};

export type PoolHistory = { chart: PoolDay[]; bands: PoolBand[]; items: PoolHistoryItem[] };

/** Chat header + own-answer stats. Null when Peek Pool is off for you. */
export type GroupPool = {
  pool_cents: number;
  peekers: number;
  reads: number;
  answers: Record<string, { reads: number; eavesdrops: number; amount_cents: number }>;
};

export type RecapStats = {
  week_start: string;
  week_end: string;
  new_members: number;
  members: number;
  xp_cents: number;
  xp_change_pct: number | null;
  peeks: number;
  eavesdroppers: number;
  pool_cents: number;
  pool_month: string;
};

export type GroupRecapSummary = { id: string; week_start: string; created_at: string; stats: RecapStats };

export type GroupRecap = {
  id: string;
  group_id: string;
  label: string;
  stats: RecapStats;
  me: {
    plan: string | null;
    eligible: boolean;
    answers_peeked: number;
    reads: number;
    earned_cents: number;
    could_cents: number;
  };
};

export const PEEK_POOL_KEY = ['peek-pool'] as const;
export const peekPoolKey = (group: string | null) => [...PEEK_POOL_KEY, 'me', group] as const;
export const groupPoolKey = (group: string) => [...PEEK_POOL_KEY, 'group', group] as const;

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

// Peek Pool RPCs are newer than the generated client types.
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (
    need().rpc as unknown as (
      fn: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function usePeekPool(group: string | null, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: peekPoolKey(group),
    enabled,
    queryFn: () => rpc<PeekPool>('peek_pool_me', { p_group: group }),
  });
}

export function usePoolAnswers(group: string | null, month?: string) {
  return useQuery({
    queryKey: [...PEEK_POOL_KEY, 'answers', group, month ?? null],
    enabled: !!group,
    queryFn: () => rpc<PoolAnswers>('peek_pool_answers', { p_group: group, p_month: month ?? null }),
  });
}

export function usePoolHistory(group: string | null, days: number, mine: boolean) {
  return useQuery({
    queryKey: [...PEEK_POOL_KEY, 'history', group, days, mine],
    enabled: !!group,
    queryFn: () =>
      rpc<PoolHistory>('peek_pool_history', { p_group: group, p_days: days, p_mine: mine }),
  });
}

export function useGroupPool(group: string, enabled: boolean) {
  return useQuery({
    queryKey: groupPoolKey(group),
    enabled,
    staleTime: 60_000,
    queryFn: () => rpc<GroupPool | null>('group_pool', { p_group: group }),
  });
}

export function useGroupRecaps(group: string, enabled: boolean) {
  return useQuery({
    queryKey: [...PEEK_POOL_KEY, 'recaps', group],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => (await rpc<GroupRecapSummary[] | null>('group_recaps', { p_group: group })) ?? [],
  });
}

export function useGroupRecap(id: string) {
  return useQuery({
    queryKey: [...PEEK_POOL_KEY, 'recap', id],
    queryFn: () => rpc<GroupRecap>('group_recap', { p_recap: id }),
  });
}

const EXPLAINER_SEEN = 'htg.peekPool.explainerSeen';

export async function explainerSeen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(EXPLAINER_SEEN)) === '1';
  } catch {
    return true;
  }
}

export function markExplainerSeen(): void {
  AsyncStorage.setItem(EXPLAINER_SEEN, '1').catch(() => {});
}

/** "1 Dec" from a YYYY-MM-DD date, read as a local date. */
export function dayMonth(day: string | null | undefined): string {
  if (!day) return '';
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** "November" from a YYYY-MM-DD month start. */
export function monthName(day: string | null | undefined): string {
  if (!day) return '';
  const [y, m] = day.slice(0, 10).split('-').map(Number);
  if (!y || !m) return day;
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long' });
}

/** "17–23 Nov". */
export function weekRange(start: string, end: string): string {
  const a = dayMonth(start);
  const b = dayMonth(end);
  const [aDay, aMonth] = a.split(' ');
  const [bDay, bMonth] = b.split(' ');
  return aMonth === bMonth ? `${aDay}\u2013${bDay} ${bMonth}` : `${a} \u2013 ${b}`;
}

/** "2m", "3h", "4d". */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
}

/** Unit value with cents: "$2.32". */
export function unitMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** Always two decimals for earnings: "$141.25". */
export function exactMoney(cents: number | null | undefined): string {
  return `$${((cents ?? 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
