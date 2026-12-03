import { getSupabase } from '@/lib/supabase';

import type { Face } from './api';

/** A poll as `poll_results` returns it (D45). Voter faces are null when the poll hides them. */
export type Poll = {
  poll_id: string;
  message_id: string;
  author_id: string | null;
  allow_multiple: boolean;
  allow_add_options: boolean;
  hide_voters: boolean;
  ends_at: string | null;
  closed: boolean;
  can_vote: boolean;
  can_add_option: boolean;
  can_close: boolean;
  voters_total: number;
  my_votes: string[];
  options: { id: string; body: string; votes: number; voters: Face[] | null }[];
};

export type NewPoll = {
  question: string;
  options: string[];
  allowMultiple: boolean;
  allowAddOptions: boolean;
  hideVoters: boolean;
  endsAt: Date | null;
};

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  const { data, error } = await (
    db.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: T; error: { message: string } | null }>
  )(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export const createPoll = (groupId: string, poll: NewPoll) =>
  call<string>('create_poll', {
    p_group: groupId,
    p_question: poll.question,
    p_options: poll.options,
    p_allow_multiple: poll.allowMultiple,
    p_allow_add_options: poll.allowAddOptions,
    p_hide_voters: poll.hideVoters,
    p_ends_at: poll.endsAt?.toISOString() ?? null,
  });

export const votePoll = (pollId: string, optionIds: string[]) =>
  call<Poll>('vote_poll', { p_poll: pollId, p_options: optionIds });

export const addPollOption = (pollId: string, body: string) =>
  call<string>('add_poll_option', { p_poll: pollId, p_body: body });

export const closePoll = (pollId: string) => call<null>('close_poll', { p_poll: pollId });

export const fetchPoll = async (messageId: string) =>
  (await call<Poll[]>('poll_results', { p_messages: [messageId] }))[0] ?? null;

/** What a vote does to the counts before the server answers. */
export function withVotes(poll: Poll, next: string[]): Poll {
  const before = new Set(poll.my_votes);
  const after = new Set(next);
  const wasVoter = before.size > 0;
  const isVoter = after.size > 0;
  return {
    ...poll,
    my_votes: next,
    voters_total: poll.voters_total + (isVoter && !wasVoter ? 1 : !isVoter && wasVoter ? -1 : 0),
    options: poll.options.map((o) => ({
      ...o,
      votes: o.votes + (after.has(o.id) ? 1 : 0) - (before.has(o.id) ? 1 : 0),
    })),
  };
}

export function pollEndsText(poll: Poll, now = Date.now()): string | null {
  if (poll.closed) return 'Final results';
  if (!poll.ends_at) return null;
  const ms = new Date(poll.ends_at).getTime() - now;
  if (ms <= 0) return 'Final results';
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `Ends in ${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Ends in ${hours}h`;
  return `Ends in ${Math.round(hours / 24)}d`;
}

export function pollError(message?: string | null): string {
  switch (message) {
    case 'poll_closed':
      return 'This poll has ended.';
    case 'cannot_vote':
      return 'Answer that day\u2019s question to vote.';
    case 'no_new_options':
      return 'Only the poll\u2019s author can add options.';
    case 'duplicate_option':
      return 'That option is already there.';
    case 'poll_full':
      return 'A poll can have up to 12 options.';
    case 'blocked_content':
      return 'That has words we don\u2019t allow here.';
    default:
      return 'Something went wrong. Try again.';
  }
}
