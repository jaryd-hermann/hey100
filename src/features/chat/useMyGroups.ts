import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/AuthProvider';
import { getSupabase } from '@/lib/supabase';

import type { GroupState } from './api';

export type GroupRow = GroupState & {
  members: { id: string; name: string; avatar_path: string | null }[];
  last: { body: string; author_name: string | null; created_at: string } | null;
  unread: number;
};

/** The user's groups for [R3]: state, a member cluster, last message and unread count. */
export function useMyGroups() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ['group', 'mine', userId],
    enabled: !!userId,
    queryFn: async (): Promise<GroupRow[]> => {
      const db = getSupabase()!;
      const { data: rows, error } = await db
        .from('memberships')
        .select('group_id, is_primary, last_read_at')
        .eq('user_id', userId!)
        .is('left_at', null)
        .order('is_primary', { ascending: false });
      if (error) throw error;

      return Promise.all(
        (rows ?? []).map(async (row) => {
          const [state, last, unread, members] = await Promise.all([
            db.rpc('group_state', { p_group: row.group_id }),
            db
              .from('messages')
              .select('body, author_id, created_at, deleted_at')
              .eq('group_id', row.group_id)
              .in('kind', ['answer', 'chat'])
              .is('hidden_at', null)
              .is('deleted_at', null)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
            db
              .from('messages')
              .select('id', { count: 'exact', head: true })
              .eq('group_id', row.group_id)
              .neq('author_id', userId!)
              .gt('created_at', row.last_read_at ?? '1970-01-01')
              .in('kind', ['answer', 'chat']),
            db.from('memberships').select('user_id').eq('group_id', row.group_id).neq('user_id', userId!).is('left_at', null).limit(3),
          ]);
          const others = (members.data ?? []).map((m) => m.user_id);
          const cluster = others.length ? others : [userId!];
          const ids = [...new Set([...cluster, last.data?.author_id].filter((v): v is string => !!v))];
          const { data: cards } = ids.length
            ? await db.from('profile_cards').select('id, name, avatar_path').in('id', ids)
            : { data: [] };
          const byId = new Map((cards ?? []).map((p) => [p.id as string, p]));
          return {
            ...(state.data as unknown as GroupState),
            members: cluster
              .map((id) => byId.get(id))
              .filter((p): p is NonNullable<typeof p> => !!p)
              .map((p) => ({ id: p.id as string, name: p.name ?? '', avatar_path: p.avatar_path })),
            last: last.data
              ? { body: last.data.body, author_name: last.data.author_id ? byId.get(last.data.author_id)?.name ?? null : null, created_at: last.data.created_at }
              : null,
            unread: unread.count ?? 0,
          };
        }),
      );
    },
  });
}
