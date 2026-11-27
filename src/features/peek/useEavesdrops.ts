import { useQuery } from '@tanstack/react-query';

import type { Face } from '@/features/chat/api';
import { getSupabase } from '@/lib/supabase';

export type EavesdropRow = {
  group_id: string;
  label: string;
  alerts: boolean;
  in_tldr: boolean;
  since: string;
  /** False once Ultimate lapses: the row stays so they can stop. */
  active: boolean;
  member_count: number;
  today: { text: string; answers: number } | null;
  last_at: string | null;
  faces: Face[];
};

export const EAVESDROPS_KEY = ['eavesdrops'] as const;

/** [R3] pink rows + [R11] switches. */
export function useEavesdrops() {
  return useQuery({
    queryKey: EAVESDROPS_KEY,
    queryFn: async () => {
      const { data, error } = await getSupabase()!.rpc('my_eavesdrops');
      if (error) throw error;
      return (data as unknown as EavesdropRow[]) ?? [];
    },
  });
}

export async function updateEavesdrop(
  groupId: string,
  patch: { alerts?: boolean; inTldr?: boolean },
) {
  const { error } = await getSupabase()!.rpc('update_eavesdrop', {
    p_group: groupId,
    p_alerts: patch.alerts,
    p_in_tldr: patch.inTldr,
  });
  if (error) throw error;
}
