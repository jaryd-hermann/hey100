import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/AuthProvider';
import { getSupabase } from '@/lib/supabase';

export type MyGroup = {
  group_id: string;
  label: string;
  band_id: string;
  kind: 'band_all' | 'category' | 'mixed';
  category: string | null;
  is_primary: boolean;
  active: boolean;
  can_rejoin: boolean;
  member_count: number;
};

export type JoinableGroup = { group_id: string; label: string; category: string | null; member_count: number };

export type Activity = { answers: number; questions_asked: number; questions_picked: number };

export type ProfileInviter = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  is_official: boolean;
};

export type InvitedBuilder = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  is_official: boolean;
  product_name: string | null;
  product_one_liner: string | null;
  band_label: string | null;
  redeemed_at: string;
  joined_at: string | null;
};

export type ProfileInvites = {
  invited_by: ProfileInviter | null;
  invited_count: number;
  invited: InvitedBuilder[];
};

export const MY_GROUPS_KEY = ['group', 'memberships'] as const;

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const db = getSupabase();
  if (!db) throw new Error('offline');
  const { data, error } = await db.rpc(fn as never, args as never);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useMyGroupList() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: [...MY_GROUPS_KEY, userId],
    enabled: !!userId,
    queryFn: () => call<MyGroup[]>('my_groups'),
  });
}

export function useJoinableGroups() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: [...MY_GROUPS_KEY, 'joinable', userId],
    enabled: !!userId,
    queryFn: () => call<JoinableGroup[]>('joinable_groups'),
  });
}

export function useActivity(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', userId, 'activity'],
    enabled: !!userId,
    queryFn: () => call<Activity | null>('profile_activity', { p_user: userId }),
  });
}

export function useProfileInvites(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', userId, 'invites'],
    enabled: !!userId,
    queryFn: () => call<ProfileInvites | null>('profile_invites', { p_user: userId }),
  });
}

export type ProfileAnswer = { id: string; body: string; created_at: string; group_id: string; question: string | null };

/** Their answers the viewer may read; RLS drops days the viewer hasn't unlocked. */
export function useProfileAnswers(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', userId, 'answers'],
    enabled: !!userId,
    queryFn: async (): Promise<ProfileAnswer[]> => {
      const { data, error } = await getSupabase()!
        .from('messages')
        .select('id, body, created_at, group_id, daily_questions(text)')
        .eq('author_id', userId!)
        .eq('kind', 'answer')
        .is('deleted_at', null)
        .is('hidden_at', null)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        body: row.body,
        created_at: row.created_at,
        group_id: row.group_id,
        question: (row.daily_questions as { text: string } | null)?.text ?? null,
      }));
    },
  });
}

export type ProfileQuestion = { id: string; text: string; status: 'open' | 'picked' | 'vetoed' | 'expired'; group_id: string; group_label: string; created_at: string };

/** [R8] Questions they suggested that the viewer may see (all of them on your own preview). */
export function useProfileQuestions(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', userId, 'questions'],
    enabled: !!userId,
    queryFn: () => call<ProfileQuestion[]>('profile_questions', { p_user: userId }),
  });
}

export const leaveGroup = (groupId: string) => call<null>('leave_group', { p_group: groupId });
export const rejoinGroup = (groupId: string) => call<null>('rejoin_group', { p_group: groupId });
export const joinCategoryGroup = (groupId: string) => call<null>('join_category_group', { p_group: groupId });
export const changePrimaryCategory = (category: string) =>
  call<{ group_id: string; moved: boolean; label: string; changes_left: number }>('change_primary_category', { p_category: category });
export const disconnectRevenue = () => call<string>('disconnect_revenue');

export function profileError(message?: string | null): string {
  switch (message) {
    case 'category_change_limit':
      return 'You\u2019ve used both category changes this month.';
    case 'same_category':
      return 'That\u2019s already your category.';
    case 'revenue_unverified':
      return 'Reconnect your revenue first.';
    case 'plan_required':
      return 'You need a plan to join groups.';
    case 'wrong_band':
      return 'That group isn\u2019t in your band anymore.';
    case 'removed':
      return 'A moderator removed you from that group.';
    case 'not_connected':
      return 'No revenue connection to disconnect.';
    case 'blocked_content':
      return 'That has words we don\u2019t allow here.';
    default:
      return 'Something went wrong. Try again.';
  }
}
