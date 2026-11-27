import { useQuery } from '@tanstack/react-query';

import type { Face } from '@/features/chat/api';
import { getSupabase } from '@/lib/supabase';

export type LadderState =
  | 'peekable'
  | 'peeked_today'
  | 'needs_answer'
  | 'needs_plan'
  | 'out_of_peeks'
  | 'beyond_plan'
  | 'eavesdropping'
  | 'empty';

export type LadderRow = {
  /** Null for a band above with no founders yet (state 'empty'). */
  group_id: string | null;
  label: string;
  bands_above: number;
  question: string | null;
  answers_today: number;
  member_count: number;
  /** A few members, today's answerers first. */
  faces: Face[];
  state: LadderState;
};

export type Ladder = { category_label: string | null; own: LadderRow[]; others: LadderRow[] };

export const LADDER_KEY = ['ladder'] as const;

/** [R3] HTG Ladder: groups above you, your category first (plan §5 states). */
export function useLadder() {
  return useQuery({
    queryKey: LADDER_KEY,
    queryFn: async (): Promise<Ladder> => {
      const { data, error } = await getSupabase()!.rpc('my_ladder');
      if (error) throw new Error(error.message);
      return data as unknown as Ladder;
    },
  });
}
