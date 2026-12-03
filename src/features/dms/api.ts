import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import type { Attachment } from '@/features/chat/api';
import { getSupabase, type Db } from '@/lib/supabase';

export type ThreadRow = {
  id: string;
  /** Either side is the official account, so it's true on every thread the official account itself sees. Use `other.is_official` for "this is the Jaryd thread". */
  is_official: boolean;
  status: 'request' | 'active';
  /** Someone asked to message you and you haven't replied or accepted. */
  is_request: boolean;
  /** You started it and they haven't replied yet. */
  awaiting_reply: boolean;
  muted: boolean;
  last_message_at: string;
  other: { id: string; name: string | null; avatar_path: string | null; is_official: boolean; product_name: string | null };
  last: { body: string; sender_id: string | null; deleted: boolean; has_media: boolean } | null;
  unread: number;
};

export type DmMessage = {
  id: string;
  thread_id: string;
  sender_id: string | null;
  body: string;
  quote_snapshot: { body: string; author_name: string | null; question: string; group_label: string } | null;
  reply_to_id: string | null;
  reply_snapshot: { body: string; sender_id: string | null; sender_name: string | null; has_media: boolean } | null;
  created_at: string;
  deleted_at: string | null;
  media: { path: string; url: string | null; width: number | null; height: number | null }[];
  reactions: Record<string, string[]>;
};

export const THREADS_KEY = ['dm', 'threads'] as const;
export const dmKey = (threadId: string) => ['dm', threadId] as const;

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (need().rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: T; error: { message: string } | null }>)(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export function useThreads() {
  return useQuery({
    queryKey: THREADS_KEY,
    queryFn: () => call<ThreadRow[]>('my_threads', {}),
  });
}

export function useDmMessages(threadId: string) {
  return useQuery({
    queryKey: [...dmKey(threadId), 'messages'],
    queryFn: async (): Promise<DmMessage[]> => {
      const db = need();
      const { data, error } = await db
        .from('dm_messages')
        .select('id, thread_id, sender_id, body, quote_snapshot, reply_to_id, reply_snapshot, created_at, deleted_at')
        .eq('thread_id', threadId)
        .order('created_at')
        .limit(500);
      if (error) throw error;
      const ids = (data ?? []).map((m) => m.id);
      if (!ids.length) return [];
      const [media, reactions] = await Promise.all([
        db.from('dm_media').select('dm_message_id, path, width, height, sort').in('dm_message_id', ids).order('sort'),
        db.from('dm_reactions').select('dm_message_id, user_id, emoji').in('dm_message_id', ids),
      ]);
      const paths = (media.data ?? []).map((m) => m.path);
      const signed = paths.length ? (await db.storage.from('dm-media').createSignedUrls(paths, 3600)).data ?? [] : [];
      const urlFor = new Map(signed.map((s) => [s.path ?? '', s.signedUrl]));
      return (data ?? []).map((m) => {
        const r: Record<string, string[]> = {};
        for (const x of reactions.data ?? []) if (x.dm_message_id === m.id) (r[x.emoji] ??= []).push(x.user_id);
        return {
          ...m,
          quote_snapshot: m.quote_snapshot as DmMessage['quote_snapshot'],
          reply_snapshot: m.reply_snapshot as DmMessage['reply_snapshot'],
          media: (media.data ?? [])
            .filter((x) => x.dm_message_id === m.id)
            .map((x) => ({ path: x.path, url: urlFor.get(x.path) ?? null, width: x.width, height: x.height })),
          reactions: r,
        };
      });
    },
  });
}

export function useDmRealtime(threadId: string) {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: dmKey(threadId) });
        void queryClient.invalidateQueries({ queryKey: THREADS_KEY });
      }, 200);
    };
    const channel = db
      .channel(`dm:${threadId}:${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_messages', filter: `thread_id=eq.${threadId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_reactions' }, refresh)
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void db.removeChannel(channel);
    };
  }, [queryClient, threadId]);
}

export const openDm = (userId: string) => call<string>('open_dm', { p_user: userId });
export const acceptDm = (threadId: string) => call<null>('accept_dm', { p_thread: threadId });
export const reactDm = (id: string, emoji: string) => call<boolean>('react_dm', { p_message: id, p_emoji: emoji });

export async function deleteDm(id: string) {
  const paths = await call<string[]>('delete_dm', { p_message: id });
  if (paths?.length) await need().storage.from('dm-media').remove(paths);
}

export async function sendDm(threadId: string, userId: string, body: string, files: Attachment[], quotedId?: string | null, replyToId?: string | null) {
  const db = need();
  const media: { path: string; mime: string; width: number; height: number }[] = [];
  for (const file of files) {
    const path = `${threadId}/${userId}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.jpg`;
    const bytes = await (await fetch(file.uri)).arrayBuffer();
    const { error } = await db.storage.from('dm-media').upload(path, bytes, { contentType: 'image/jpeg' });
    if (error) throw error;
    media.push({ path, mime: 'image/jpeg', width: file.width, height: file.height });
  }
  return call<string>('send_dm', { p_thread: threadId, p_body: body, p_media: media, p_quoted: quotedId ?? null, p_reply_to: replyToId ?? null });
}

export async function markDmRead(threadId: string, userId: string) {
  await need().from('dm_participants').update({ last_read_at: new Date().toISOString() }).eq('thread_id', threadId).eq('user_id', userId);
}

export async function setDmState(threadId: string, userId: string, patch: { muted?: boolean; hidden?: boolean }) {
  const { error } = await need().from('dm_participants').update(patch).eq('thread_id', threadId).eq('user_id', userId);
  if (error) throw error;
}

export function dmError(message?: string | null): string {
  switch (message) {
    case 'cannot_dm':
      return 'You can\u2019t message this person.';
    case 'blocked_content':
      return 'That message has words we don\u2019t allow here.';
    case 'bad_reply':
      return 'That message can\u2019t be replied to.';
    case 'bad_quote':
      return 'That answer can\u2019t be quoted.';
    case 'too_many_images':
      return 'Up to 4 images per message.';
    default:
      return 'Something went wrong. Try again.';
  }
}
