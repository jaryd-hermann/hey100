import { useQuery } from '@tanstack/react-query';

import type { PendingGroup } from '@/features/chat/usePendingGroup';
import { getSupabase } from '@/lib/supabase';

export type Placement = {
  group_id: string;
  label: string;
  band_id: string;
  band_label: string;
  category_label: string | null;
  member_count: number;
  /** Your real MRR plus band midpoints for the others until the group is big enough (D18). */
  combined_mrr_cents: number;
  combined_mrr_estimated: boolean;
  answers_today: number;
  members: { id: string; name: string; avatar_path: string | null }[];
  today_question: string | null;
  /** Everyone in every band above (not only the 3 on the ladder). */
  founders_above: number;
  /** Up to 3 bands directly above, highest first. Combined MRR is per-group D18-safe, summed. */
  above: {
    band_id: string;
    label: string;
    answers_today: number;
    founders: number;
    combined_mrr_cents: number;
    combined_mrr_estimated: boolean;
  }[];
  /**
   * Set when your own band's group isn't open yet: the fields above describe the
   * holding group you're in meanwhile (at or below your band).
   */
  pending?: PendingGroup | null;
};

export const PLACEMENT_KEY = ['placement'] as const;

/**
 * `place` runs `place_me()` (idempotent: an already-placed account gets its
 * group back); otherwise this only reads the current placement.
 */
export function usePlacement({ place }: { place: boolean }) {
  return useQuery({
    queryKey: [...PLACEMENT_KEY, place],
    queryFn: async (): Promise<Placement | null> => {
      const db = getSupabase();
      if (!db) return null;
      const { data, error } = place ? await db.rpc('place_me') : await db.rpc('my_placement');
      if (error) throw new Error(error.message);
      return data as unknown as Placement | null;
    },
    retry: 1,
  });
}

export function placementError(message: string | undefined): string {
  switch (message) {
    case 'banned':
      return 'This account has been suspended.';
    case 'revenue_unverified':
      return 'Your revenue needs verifying first.';
    case 'product_required':
      return 'Add your product first.';
    case 'terms_required':
    case 'ai_consent_required':
      return 'Accept the terms and AI processing first.';
    default:
      return "We couldn't place you in a group. Try again.";
  }
}
