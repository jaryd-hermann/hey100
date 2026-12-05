import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/AuthProvider';
import { getSupabase } from '@/lib/supabase';

/** A group you unlocked that opens once enough founders are waiting. No members or MRR. */
export type PendingGroup = {
  group_id: string;
  status: 'pending';
  /** "$10–25k · SaaS" */
  label: string;
  /** "$10–25k SaaS" */
  title: string;
  band_id: string;
  band_label: string;
  category_label: string | null;
  min_members: number;
  waiting_for: number;
  since: string;
  /** Founders waiting, you first. Name and avatar only (D52). */
  waiting: { id: string; name: string | null; avatar_path: string | null }[];
  /** The open group you're in until this one opens. */
  holding: { group_id: string; label: string; title: string } | null;
};

/** The pending group you're waiting for, if any (`my_pending_group`). */
export function usePendingGroup() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ['group', 'pending', userId],
    enabled: !!userId,
    queryFn: async (): Promise<PendingGroup | null> => {
      const { data, error } = await getSupabase()!.rpc('my_pending_group');
      if (error) throw error;
      return (data as unknown as PendingGroup | null) ?? null;
    },
  });
}
