import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { PendingGroup } from '@/features/chat/usePendingGroup';
import { getSupabase } from '@/lib/supabase';

export type BandChange = {
  direction: 'up' | 'down';
  from: string;
  to: string;
  from_label: string;
  to_label: string;
  group_id: string;
  group_label: string;
  at: string;
  /** The new band's group isn't open yet; `group_id` is where you wait meanwhile. */
  pending?: PendingGroup | null;
};

export const BAND_CHANGE_KEY = ['band-change'];

/** The last band move from the monthly re-check (or a reconnect) the user hasn't seen. */
export function useBandChange() {
  return useQuery({
    queryKey: BAND_CHANGE_KEY,
    queryFn: async () => {
      const { data, error } = await getSupabase()!.rpc('my_band_change');
      if (error) throw error;
      return (data as BandChange | null) ?? null;
    },
  });
}

export function useAckBandChange() {
  const queryClient = useQueryClient();
  return async () => {
    queryClient.setQueryData(BAND_CHANGE_KEY, null);
    await getSupabase()?.rpc('ack_band_change');
  };
}
