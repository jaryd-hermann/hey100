import { useQuery } from '@tanstack/react-query';

import { formatMrr } from '@/features/revenue/api';
import { getSupabase } from '@/lib/supabase';

export type Period = 'week' | 'all';

export type TldrAuthor = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  product_name: string | null;
  band_label: string | null;
  /** Only present when the author shares exact MRR. */
  exact_mrr_cents: number | null;
};

export type TldrQuestion = {
  day_id: string;
  group_id: string;
  label: string;
  question: string;
  question_date: string;
  answers: number;
  replies: number;
  participant_mrr_cents: number;
  above: number;
  readable: boolean;
  mine: boolean;
  eavesdropped: boolean;
  avatars: { id: string; name: string | null; avatar_path: string | null }[];
};

export type TldrAnswer = {
  message_id: string;
  day_id: string;
  group_id: string;
  label: string;
  question: string;
  body: string;
  truncated?: boolean;
  readable: boolean;
  above: number;
  mine: boolean;
  eavesdropped: boolean;
  author: TldrAuthor | null;
  reply_mrr_cents?: number;
  reply_count?: number;
};

export type TldrInsight = {
  id: string;
  kind: 'group_insight' | 'theme_insight';
  text: string;
  detail: string | null;
  theme: string | null;
  theme_label: string | null;
  group_id: string | null;
  label: string | null;
  yours: boolean;
  eavesdropped: boolean;
};

export type TldrTheme = { slug: string; label: string; blurb: string; color: string; answers: number; groups: number; hot: boolean; insight: string | null };

export type Bookmark = {
  id: string;
  message_id: string | null;
  group_id: string | null;
  label: string | null;
  question: string | null;
  body: string | null;
  removed: boolean;
  mine: boolean;
  above: boolean;
  eavesdropped: boolean;
  author: TldrAuthor | null;
  created_at: string;
};

export type Citation = { message_id: string; day_id: string; group_id: string; label: string; question: string; excerpt: string; mine: boolean; above: number; author: TldrAuthor | null };
export type Suggestion = { kind: 'ask_group'; text: string } | { kind: 'peek'; group_id: string; label: string };
export type AskResult = { conversation_id: string; answer: string; citations: Citation[]; suggestions: Suggestion[]; asks_left: number | null };

export const TLDR_KEY = ['tldr'] as const;

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  const { data, error } = await (db.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: T; error: { message: string } | null }>)(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export function useTldrFeed(period: Period, theme: string | null) {
  return useQuery({
    queryKey: [...TLDR_KEY, 'feed', period, theme],
    queryFn: () => call<{ questions: TldrQuestion[]; answers: TldrAnswer[]; insights: TldrInsight[] }>('tldr_feed', { p_period: period, p_theme: theme }),
  });
}

export function useTldrThemes(period: Period) {
  return useQuery({ queryKey: [...TLDR_KEY, 'themes', period], queryFn: () => call<TldrTheme[]>('tldr_themes', { p_period: period }) });
}

export function useBookmarks() {
  return useQuery({ queryKey: [...TLDR_KEY, 'saved'], queryFn: () => call<Bookmark[]>('my_bookmarks') });
}

export function useTldrSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: [...TLDR_KEY, 'search', q],
    enabled: q.length >= 2,
    queryFn: () => call<{ answers: TldrAnswer[]; questions: TldrQuestion[]; saved: Bookmark[] }>('tldr_search', { p_query: q }),
  });
}

export function useTldrUsage() {
  return useQuery({ queryKey: [...TLDR_KEY, 'usage'], queryFn: () => call<{ plan: string; used: number; limit: number | null }>('tldr_usage') });
}

export const askTldr = (question: string, conversationId: string | null) => call<AskResult>('tldr_ask', { p_question: question, p_conversation: conversationId });

export type AskConversation = { id: string; title: string | null; created_at: string; asks: number };
export type PastAsk = { question: string; answer: string | null; citations: Citation[]; suggestions: Suggestion[]; created_at: string };

/** Your past Ask chats, newest first. RLS limits both tables to your own rows. */
export function useAskHistory(enabled: boolean) {
  return useQuery({
    queryKey: [...TLDR_KEY, 'history'],
    enabled,
    queryFn: async (): Promise<AskConversation[]> => {
      const { data, error } = await getSupabase()!
        .from('tldr_conversations')
        .select('id, title, created_at, tldr_asks(count)')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw new Error(error.message);
      return (data ?? []).map((c) => ({
        id: c.id,
        title: c.title,
        created_at: c.created_at,
        asks: (c.tldr_asks as unknown as { count: number }[])[0]?.count ?? 0,
      }));
    },
  });
}

export async function loadConversation(id: string): Promise<PastAsk[]> {
  const { data, error } = await getSupabase()!
    .from('tldr_asks')
    .select('question, answer, citations, suggestions, created_at')
    .eq('conversation_id', id)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as PastAsk[];
}

/** Exact MRR only when the author shares it; otherwise their band. */
export function authorMrr(author: TldrAuthor | null): string | null {
  if (!author) return null;
  return author.exact_mrr_cents != null ? formatMrr(author.exact_mrr_cents) : author.band_label;
}

export function askError(message?: string | null): string {
  switch (message) {
    case 'ask_quota':
      return 'You\u2019ve used this month\u2019s asks. Pro has unlimited.';
    case 'plan_required':
      return 'Ask needs a plan.';
    case 'bad_length':
      return 'Ask a slightly longer question.';
    default:
      return 'Something went wrong. Try again.';
  }
}
