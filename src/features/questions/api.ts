import { useQuery } from '@tanstack/react-query';

import { getSupabase, type Db } from '@/lib/supabase';

export type QueueItem = {
  id: string;
  text: string;
  source: 'member' | 'ai' | 'admin';
  author_id: string | null;
  author_name: string | null;
  mine: boolean;
  /** Runner-up from today's vote, carried into tomorrow's queue (D47). */
  carried?: boolean;
  votes: number;
  voted: boolean;
  created_at: string;
};

export type Queue = {
  for_date: string;
  closes_at: string;
  can_submit: boolean;
  my_candidate_id: string | null;
  items: QueueItem[];
};

export const MAX_QUESTION = 140;

export const queueKey = (groupId: string) => ['group', groupId, 'queue'] as const;

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

export function useQueue(groupId: string) {
  return useQuery({
    queryKey: queueKey(groupId),
    queryFn: async () => {
      const { data, error } = await need().rpc('question_queue', { p_group: groupId });
      if (error) throw error;
      return data as unknown as Queue;
    },
  });
}

export async function submitQuestion(groupId: string, text: string) {
  const { error } = await need().rpc('submit_question', { p_group: groupId, p_text: text });
  if (error) throw new Error(error.message);
}

export async function withdrawQuestion(candidateId: string) {
  const { error } = await need().rpc('withdraw_question', { p_candidate: candidateId });
  if (error) throw new Error(error.message);
}

export async function voteQuestion(candidateId: string) {
  const { data, error } = await need().rpc('vote_question', { p_candidate: candidateId });
  if (error) throw new Error(error.message);
  return data as unknown as { voted: boolean; votes: number };
}

export function questionError(message?: string | null): string {
  switch (message) {
    case 'already_submitted':
      return 'You\u2019ve already asked today. One question a day.';
    case 'bad_length':
      return `Questions are 5 to ${MAX_QUESTION} characters.`;
    case 'blocked_content':
      return 'That question has words we don\u2019t allow here.';
    case 'cannot_post':
      return 'You can\u2019t ask in this group right now.';
    case 'own_question':
      return 'You can\u2019t vote for your own question.';
    case 'voting_closed':
      return 'Voting closed. Tomorrow\u2019s question is already picked.';
    default:
      return 'Something went wrong. Try again.';
  }
}
