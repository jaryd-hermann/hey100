import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';

import { captureEvent } from '@/lib/analytics';
import { getSupabase, type Db } from '@/lib/supabase';

import {
  attachmentError,
  MEDIA_COLUMNS,
  sendWithAttachments,
  signMedia,
  type Attachment,
  type Media,
  type MediaRow,
  type UploadControl,
} from './attachments';
import type { Poll } from './polls';

export type { Attachment, Media, UploadControl };

export type GroupState = {
  group_id: string;
  label: string;
  band_id: string;
  category: string | null;
  member_count: number;
  combined_mrr_cents: number;
  answers_today: number;
  peeks_today: number;
  /** Every peek this group has had. Never who. */
  peeks_total: number;
  today: {
    id: string;
    date: string;
    text: string;
    asked_by: string | null;
    replies: number;
    peeks: number;
  } | null;
  is_member: boolean;
  can_post: boolean;
  answered_today: boolean;
  can_read_today: boolean;
  bands_above: number | null;
  is_primary: boolean;
  muted: boolean;
  last_read_at: string | null;
  /** Only for groups you're not in. */
  peek: PeekInfo | null;
};

export type PeekState =
  | 'not_above'
  | 'needs_plan'
  | 'eavesdropping'
  | 'beyond_plan'
  | 'peeked_today'
  | 'needs_answer'
  | 'out_of_peeks'
  | 'peekable';

export type PeekInfo = {
  state: PeekState;
  plan: 'none' | 'member' | 'pro' | 'ultimate';
  peeks_left: number;
  weekly_limit: number | null;
  credits: number;
};

export type Face = { id: string; name: string | null; avatar_path: string | null };

export type GroupDay = {
  id: string;
  date: string;
  text: string;
  theme: string | null;
  asked_by: string | null;
  answered: boolean;
  readable: boolean;
  answers: number;
  replies: number;
  peeks: number;
  /** Combined MRR of everyone who answered (band midpoints unless they share exact). */
  power_cents: number;
  faces: Face[];
};

export type Author = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  band_id: string | null;
  exact_mrr_cents: number | null;
  product_name: string | null;
  is_official: boolean | null;
  /** Highest verified MRR in this group (ranked on the real MRR, never sent). */
  crowned?: boolean;
};

export type ChatMessage = {
  id: string;
  group_id: string;
  author_id: string | null;
  day_question_id: string | null;
  kind: 'answer' | 'chat' | 'thread_reply' | 'system';
  parent_id: string | null;
  also_in_group: boolean;
  quoted_message_id: string | null;
  body: string;
  answered_late: boolean;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  author: Author | null;
  media: Media[];
  /** emoji → user ids */
  reactions: Record<string, string[]>;
  reply_count: number;
  quoted: (Pick<ChatMessage, 'id' | 'body' | 'deleted_at'> & { author_name: string | null }) | null;
  /** Set when the message is a poll (D45); the body is its question. */
  poll: Poll | null;
};

export const groupKey = (groupId: string) => ['group', groupId] as const;

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

/** RPC errors carry our `raise exception` code as the message. */
export function chatError(message?: string | null): string {
  switch (message) {
    case 'answer_first':
      return 'Answer today\u2019s question first.';
    case 'already_answered':
      return 'You already answered this one.';
    case 'blocked_content':
      return 'That message has words we don\u2019t allow here.';
    case 'cannot_post':
      return 'You can\u2019t post in this group right now.';
    case 'edit_window_closed':
      return 'Edits close 15 minutes after posting.';
    case 'locked':
      return 'Answer that day\u2019s question to reply.';
    case 'empty':
      return 'Write something first.';
    case 'poll_options':
      return 'A poll needs 2 to 12 different options.';
    case 'bad_end_time':
      return 'Pick an end time in the future.';
    case 'too_long':
      return 'That\u2019s too long.';
    default:
      return attachmentError(message) ?? 'Something went wrong. Try again.';
  }
}

export function useGroupState(groupId: string) {
  return useQuery({
    queryKey: [...groupKey(groupId), 'state'],
    queryFn: async () => {
      const { data, error } = await need().rpc('group_state', { p_group: groupId });
      if (error) throw error;
      return data as unknown as GroupState | null;
    },
  });
}

const DAYS_PAGE = 5;

export function useGroupDays(groupId: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...groupKey(groupId), 'days'],
    enabled,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await need().rpc('group_days', {
        p_group: groupId,
        p_before: pageParam ?? undefined,
        p_limit: DAYS_PAGE,
      });
      if (error) throw error;
      return (data as unknown as GroupDay[]) ?? [];
    },
    getNextPageParam: (last) => (last.length < DAYS_PAGE ? null : last[last.length - 1].date),
  });
}

/** One day, by date. group_days pages backwards, so ask for the day before the next one. */
export function useGroupDay(groupId: string, date: string) {
  return useQuery({
    queryKey: [...groupKey(groupId), 'day', date],
    queryFn: async () => {
      const [y, m, d] = date.split('-').map(Number);
      const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
      const { data, error } = await need().rpc('group_days', {
        p_group: groupId,
        p_before: next,
        p_limit: 1,
      });
      if (error) throw error;
      const day = ((data as unknown as GroupDay[]) ?? [])[0];
      return day?.date === date ? day : null;
    },
  });
}

/** Every page of past questions, newest first. */
export function useAllQuestions(groupId: string) {
  return useInfiniteQuery({
    queryKey: [...groupKey(groupId), 'questions'],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await need().rpc('group_days', {
        p_group: groupId,
        p_before: pageParam ?? undefined,
        p_limit: 20,
      });
      if (error) throw error;
      return (data as unknown as GroupDay[]) ?? [];
    },
    getNextPageParam: (last) => (last.length < 20 ? null : last[last.length - 1].date),
  });
}

export type SearchHit = {
  id: string;
  kind: ChatMessage['kind'];
  parent_id: string | null;
  body: string;
  created_at: string;
  day_id: string;
  date: string;
  question: string;
  author: Pick<Author, 'id' | 'name' | 'avatar_path' | 'band_id' | 'exact_mrr_cents'> | null;
};

export function useGroupSearch(groupId: string, query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: [...groupKey(groupId), 'search', q],
    enabled: q.length >= 2,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const { data, error } = await need().rpc('group_search', { p_group: groupId, p_query: q });
      if (error) throw error;
      return data as unknown as {
        questions: { id: string; date: string; text: string }[];
        messages: SearchHit[];
      };
    },
  });
}

const MESSAGE_COLUMNS =
  'id, group_id, author_id, day_question_id, kind, parent_id, also_in_group, quoted_message_id, body, answered_late, created_at, edited_at, deleted_at';

type Row = Omit<ChatMessage, 'author' | 'media' | 'reactions' | 'reply_count' | 'quoted' | 'poll'>;

/** Authors, media, reactions and reply counts for a page of rows. */
async function hydrate(
  db: Db,
  rows: Row[],
  replyRows: { parent_id: string | null }[],
  /** In the room, a thread reply quotes the answer it replies to. */
  parentQuotes = false,
): Promise<ChatMessage[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const quoteOf = (r: Row) =>
    r.quoted_message_id ?? (parentQuotes && r.kind === 'thread_reply' ? r.parent_id : null);
  const quotedIds = [...new Set(rows.map(quoteOf).filter((v): v is string => !!v))];

  const [quotedRes, mediaRes, reactionRes, pollRes] = await Promise.all([
    quotedIds.length
      ? db.from('messages').select('id, body, deleted_at, author_id').in('id', quotedIds)
      : Promise.resolve({
          data: [] as {
            id: string;
            body: string;
            deleted_at: string | null;
            author_id: string | null;
          }[],
          error: null,
        }),
    db
      .from('message_media')
      .select(`message_id, ${MEDIA_COLUMNS}`)
      .in('message_id', ids)
      .order('sort'),
    db
      .from('reactions')
      .select('message_id, user_id, emoji')
      .in('message_id', ids)
      .order('created_at'),
    rows.some((r) => r.kind === 'chat')
      ? db.rpc('poll_results', { p_messages: ids })
      : Promise.resolve({ data: [] }),
  ]);
  const polls = new Map(((pollRes.data ?? []) as Poll[]).map((p) => [p.message_id, p]));

  const authorIds = [
    ...new Set(
      [...rows.map((r) => r.author_id), ...(quotedRes.data ?? []).map((q) => q.author_id)].filter(
        (v): v is string => !!v,
      ),
    ),
  ];
  const [{ data: authors }, { data: crowned }] = authorIds.length
    ? await Promise.all([
        db
          .from('profile_cards')
          .select('id, name, avatar_path, band_id, exact_mrr_cents, product_name, is_official')
          .in('id', authorIds),
        db.rpc('crowned_users', { p_ids: authorIds, p_group: rows[0].group_id }),
      ])
    : [{ data: [] }, { data: [] }];
  const crowns = new Set(crowned ?? []);
  const byId = new Map(
    (authors ?? []).map((a) => [
      a.id as string,
      { ...(a as Author), crowned: crowns.has(a.id as string) },
    ]),
  );

  const mediaRows = (mediaRes.data ?? []) as unknown as (MediaRow & { message_id: string })[];
  const toMedia = await signMedia(db, 'message-media', mediaRows);
  const media = new Map<string, Media[]>();
  for (const m of mediaRows) {
    const list = media.get(m.message_id) ?? [];
    list.push(toMedia(m));
    media.set(m.message_id, list);
  }

  const reactions = new Map<string, Record<string, string[]>>();
  for (const r of reactionRes.data ?? []) {
    const map = reactions.get(r.message_id) ?? {};
    (map[r.emoji] ??= []).push(r.user_id);
    reactions.set(r.message_id, map);
  }

  const replies = new Map<string, number>();
  for (const r of replyRows)
    if (r.parent_id) replies.set(r.parent_id, (replies.get(r.parent_id) ?? 0) + 1);

  const quoted = new Map((quotedRes.data ?? []).map((q) => [q.id, q]));

  return rows.map((r) => {
    const quotedId = quoteOf(r);
    const q = quotedId ? quoted.get(quotedId) : undefined;
    return {
      ...r,
      author: r.author_id ? (byId.get(r.author_id) ?? null) : null,
      media: media.get(r.id) ?? [],
      reactions: reactions.get(r.id) ?? {},
      reply_count: replies.get(r.id) ?? 0,
      poll: polls.get(r.id) ?? null,
      quoted: q
        ? {
            id: q.id,
            body: q.body,
            deleted_at: q.deleted_at,
            author_name: q.author_id ? (byId.get(q.author_id)?.name ?? null) : null,
          }
        : null,
    };
  });
}

/** Room messages for the readable days loaded so far. RLS drops anything locked. */
export function useDayMessages(groupId: string, dayIds: string[]) {
  const key = dayIds.join(',');
  return useQuery({
    queryKey: [...groupKey(groupId), 'messages', key],
    enabled: dayIds.length > 0,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const db = need();
      const [main, replies] = await Promise.all([
        db
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('group_id', groupId)
          .in('day_question_id', dayIds)
          .is('hidden_at', null)
          .or('kind.in.(answer,chat,system),also_in_group.eq.true')
          .order('created_at'),
        db
          .from('messages')
          .select('parent_id')
          .eq('group_id', groupId)
          .in('day_question_id', dayIds)
          .eq('kind', 'thread_reply')
          .is('deleted_at', null),
      ]);
      if (main.error) throw main.error;
      return hydrate(db, (main.data ?? []) as Row[], replies.data ?? [], true);
    },
  });
}

/** [Q1] Every answer to one day, each with its reply count. */
export function useDayAnswers(groupId: string, dayId: string | undefined) {
  return useQuery({
    queryKey: [...groupKey(groupId), 'answers', dayId],
    enabled: !!dayId,
    queryFn: async () => {
      const db = need();
      const [main, replies] = await Promise.all([
        db
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('day_question_id', dayId!)
          .eq('kind', 'answer')
          .is('hidden_at', null)
          .order('created_at'),
        db
          .from('messages')
          .select('parent_id')
          .eq('day_question_id', dayId!)
          .eq('kind', 'thread_reply')
          .is('deleted_at', null),
      ]);
      if (main.error) throw main.error;
      return hydrate(db, (main.data ?? []) as Row[], replies.data ?? []);
    },
  });
}

export function useThread(groupId: string, parentId: string) {
  return useQuery({
    queryKey: [...groupKey(groupId), 'thread', parentId],
    queryFn: async () => {
      const db = need();
      const { data, error } = await db
        .from('messages')
        .select(MESSAGE_COLUMNS)
        .or(`id.eq.${parentId},parent_id.eq.${parentId}`)
        .is('hidden_at', null)
        .order('created_at');
      if (error) throw error;
      const rows = (data ?? []) as Row[];
      const all = await hydrate(
        db,
        rows,
        rows.filter((r) => r.parent_id === parentId),
      );
      return {
        parent: all.find((m) => m.id === parentId) ?? null,
        replies: all.filter((m) => m.id !== parentId),
      };
    },
  });
}

/** One channel per open group. Changes still pass RLS, so locked days never stream. */
export function useGroupRealtime(groupId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !enabled) return;
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(
        () => void queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
        250,
      );
    };
    const channel = db
      // supabase-js reuses a channel with the same name, so the thread screen on top of the group screen needs its own.
      .channel(`group:${groupId}:${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `group_id=eq.${groupId}` },
        refresh,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, refresh)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'polls', filter: `group_id=eq.${groupId}` },
        refresh,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'daily_questions',
          filter: `group_id=eq.${groupId}`,
        },
        refresh,
      )
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void db.removeChannel(channel);
    };
  }, [enabled, groupId, queryClient]);
}

export async function markRead(groupId: string, userId: string) {
  await need()
    .from('memberships')
    .update({ last_read_at: new Date().toISOString() })
    .eq('group_id', groupId)
    .eq('user_id', userId);
}

export async function setMuted(groupId: string, userId: string, muted: boolean) {
  const { error } = await need()
    .from('memberships')
    .update({ muted })
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw error;
}

export type NotifyMode = 'stream' | 'digest';
export type GroupNotify = {
  mode: NotifyMode;
  recommended: NotifyMode;
  chosen: boolean;
  muted: boolean;
};

export const groupNotifyKey = (groupId: string) => ['group-notify', groupId] as const;

export async function getGroupNotify(groupId: string): Promise<GroupNotify | null> {
  const { data, error } = await need().rpc('group_notify', { p_group: groupId });
  if (error) throw error;
  return (data ?? null) as GroupNotify | null;
}

export async function setGroupNotify(groupId: string, mode: NotifyMode) {
  const { error } = await need().rpc('set_group_notify', { p_group: groupId, p_mode: mode });
  if (error) throw error;
}

/* ---------------------------------------------------------------- */
/* Writes                                                           */
/* ---------------------------------------------------------------- */

const withMedia = <T>(
  groupId: string,
  userId: string,
  files: Attachment[],
  upload: UploadControl | undefined,
  send: (media: unknown[]) => Promise<T>,
) => sendWithAttachments('message-media', `${groupId}/${userId}`, files, upload, send);

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (
    need().rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: T; error: { message: string } | null }>
  )(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export async function postAnswer(
  groupId: string,
  userId: string,
  dayId: string,
  body: string,
  files: Attachment[],
  upload?: UploadControl,
) {
  return withMedia(groupId, userId, files, upload, (media) =>
    call<string>('post_answer', { p_day: dayId, p_body: body, p_media: media }),
  );
}

export async function postMessage(
  groupId: string,
  userId: string,
  body: string,
  files: Attachment[],
  opts: {
    parentId?: string | null;
    alsoInGroup?: boolean;
    quotedId?: string | null;
    upload?: UploadControl;
  } = {},
) {
  return withMedia(groupId, userId, files, opts.upload, (media) =>
    call<string>('post_message', {
      p_group: groupId,
      p_body: body,
      p_media: media,
      p_parent: opts.parentId ?? null,
      p_also_in_group: opts.alsoInGroup ?? false,
      p_quoted: opts.quotedId ?? null,
    }),
  );
}

/** Today by default; a past date opens that day (and counts toward the group's Peek Pool). */
export const startPeek = async (groupId: string, date?: string) => {
  const result = await call<{
    source: 'ultimate' | 'weekly' | 'credit' | 'already';
    peeks_left: number;
  }>('start_peek', { p_group: groupId, ...(date ? { p_date: date } : {}) });
  if (result.source !== 'already') captureEvent('peek_started', { source: result.source });
  return result;
};

export const setEavesdrop = async (groupId: string, on: boolean) => {
  const result = await call<{ eavesdropping: boolean }>('set_eavesdrop', {
    p_group: groupId,
    p_on: on,
  });
  captureEvent(on ? 'eavesdrop_started' : 'eavesdrop_stopped');
  return result;
};

export function peekError(message?: string | null): string {
  switch (message) {
    case 'needs_answer':
      return 'Answer today\u2019s question in your group first.';
    case 'no_peeks':
      return 'You\u2019re out of peeks.';
    case 'beyond_plan':
      return 'This group is beyond your plan\u2019s reach.';
    case 'needs_plan':
      return 'Your plan doesn\u2019t include peeks.';
    case 'bad_date':
      return 'That day isn\u2019t open to peek.';
    case 'no_question':
      return 'There\u2019s no question on that day.';
    default:
      return 'Couldn\u2019t start the peek. Try again.';
  }
}

export const editMessage = (id: string, body: string) =>
  call<null>('edit_message', { p_message: id, p_body: body });

export async function deleteMessage(id: string) {
  const paths = await call<string[]>('delete_message', { p_message: id });
  if (paths?.length) await need().storage.from('message-media').remove(paths);
}

export const react = (id: string, emoji: string) =>
  call<boolean>('react', { p_message: id, p_emoji: emoji });
export const toggleBookmark = (id: string) => call<boolean>('toggle_bookmark', { p_message: id });

export type ReportTarget = 'user' | 'message' | 'dm_message' | 'group' | 'question';
export type ReportReason = 'spam' | 'fake_revenue' | 'harassment' | 'sharing_outside' | 'other';

export const report = (type: ReportTarget, id: string, reason: ReportReason, note?: string) =>
  call<string>('report', {
    p_target_type: type,
    p_target_id: id,
    p_reason: reason,
    p_note: note ?? null,
  });
export const blockUser = (id: string) => call<null>('block_user', { p_user: id });
export const unblockUser = (id: string) => call<null>('unblock_user', { p_user: id });

export function useMyBookmarks() {
  return useQuery({
    queryKey: ['bookmarks'],
    queryFn: async () => {
      const { data, error } = await need().from('bookmarks').select('message_id');
      if (error) throw error;
      return new Set((data ?? []).map((b) => b.message_id).filter((v): v is string => !!v));
    },
  });
}

export const BLOCKS_KEY = ['blocks'] as const;

/** People the user blocked. Their messages drop out of the user's rooms. */
export function useBlockedIds() {
  const q = useQuery({
    queryKey: BLOCKS_KEY,
    queryFn: async () => {
      const { data, error } = await need().from('user_blocks').select('blocked_id');
      if (error) throw error;
      return data ?? [];
    },
  });
  return useMemo(() => new Set((q.data ?? []).map((b) => b.blocked_id)), [q.data]);
}

/** Message ids the user reported, hidden from their view right away. */
export function useReportedIds() {
  const q = useQuery({
    queryKey: ['reports', 'mine'],
    queryFn: async () => {
      const { data, error } = await need().from('reports').select('target_id, target_type');
      if (error) throw error;
      return data ?? [];
    },
  });
  return useMemo(
    () =>
      new Set((q.data ?? []).filter((r) => r.target_type === 'message').map((r) => r.target_id)),
    [q.data],
  );
}
