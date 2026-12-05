import { useQuery } from '@tanstack/react-query';

import { getSupabase } from '@/lib/supabase';

export const DEV_ORANGE = '#FF5A1F';
export const DEV_STATUS_KEY = ['dev', 'status'] as const;

export type DevBatch = {
  id: string;
  created_at: string;
  users: number;
  groups: number;
  days: number;
  stats: { in_my_group?: number; answers_today?: number; days?: number; target?: string };
};

export type TriggerKind = 'reply_to_my_answer' | 'incoming_dm' | 'group_chatter' | 'group_above_answers' | 'weekly_tldr';

/** Calls the admin-only `dev-tools` edge function and surfaces its error text. */
export async function devTools<T>(body: Record<string, unknown>): Promise<T> {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  const { data, error } = await db.functions.invoke('dev-tools', { body });
  if (error) {
    const context = (error as { context?: Response }).context;
    const detail = context ? await context.json().catch(() => null) : null;
    throw new Error((detail as { error?: string } | null)?.error ?? error.message);
  }
  return data as T;
}

export function useDevStatus(enabled: boolean) {
  return useQuery({
    queryKey: DEV_STATUS_KEY,
    enabled,
    queryFn: () => devTools<{ batches: DevBatch[]; stray_users: number }>({ action: 'status' }),
  });
}

async function call(fn: string, args: Record<string, unknown> = {}) {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  const { error } = await (db.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ error: { message: string } | null }>)(fn, args);
  if (error) throw new Error(error.message);
}

export const devSetPlan = (plan: 'member' | 'pro' | 'ultimate') => call('dev_set_my_plan', { p_plan: plan });
export const devResetPeeks = (credits: number) => call('dev_reset_peeks', { p_credits: credits });
export const devClearAnswer = () => call('dev_clear_my_answer_today');
export const devMockPendingGroup = (on: boolean) => call('dev_mock_pending_group', { p_on: on });

/** Peek Pool QA (D53): make yourself eligible, seed peeks into your group, write this week's recap, or reset. */
export async function devPeekPool(action: 'eligible' | 'activity' | 'recap' | 'reset'): Promise<string> {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  const { data, error } = await (
    db.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: { message?: string } | null; error: { message: string } | null }>
  )('dev_peek_pool', { p_action: action });
  if (error) throw new Error(error.message);
  return data?.message ?? 'Done';
}

/** Mirrors the edge function's cast: your band, then up to 3 bands above plus 2 in another category. */
export function seedEstimate(perGroup: number, withAbove: boolean) {
  return withAbove ? perGroup + 3 * Math.max(2, Math.round(perGroup / 3)) + 2 : perGroup;
}
