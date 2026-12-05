import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type { Face } from '@/features/chat/api';
import { getSupabase } from '@/lib/supabase';

export type PastSort = 'recent' | 'answered' | 'power' | 'peeks';
export type PastCategory = { key: string; label: string; questions: number };

export type PastQuestion = {
  id: string;
  date: string;
  text: string;
  group_id: string;
  group_label: string;
  /** That group's today, for the TODAY label. */
  today: string;
  readable: boolean;
  mine: boolean;
  above: number;
  answers: number;
  replies: number;
  power_cents: number;
  /** Distinct peekers of the group that day, as on the question page. */
  peeks: number;
  faces: Face[];
};

const PAGE = 20;
export const PAST_KEY = ['past-questions'] as const;

export function usePastCategories() {
  return useQuery({
    queryKey: [...PAST_KEY, 'categories'],
    queryFn: async () => {
      const { data, error } = await getSupabase()!.rpc('past_question_categories');
      if (error) throw error;
      return (data as unknown as PastCategory[]) ?? [];
    },
  });
}

/** [PQ] Questions across your groups and the groups above, one category at a time. */
export function usePastQuestions(category: string | undefined, sort: PastSort) {
  return useInfiniteQuery({
    queryKey: [...PAST_KEY, category, sort],
    enabled: !!category,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await getSupabase()!.rpc('past_questions', {
        p_category: category!,
        p_sort: sort,
        p_offset: pageParam,
        p_limit: PAGE,
      });
      if (error) throw error;
      return (data as unknown as PastQuestion[]) ?? [];
    },
    getNextPageParam: (last, all) => (last.length < PAGE ? null : all.length * PAGE),
  });
}
