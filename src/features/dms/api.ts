import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import {
  attachmentError,
  MEDIA_COLUMNS,
  sendWithAttachments,
  signMedia,
  type Attachment,
  type Media,
  type MediaRow,
  type UploadControl,
} from '@/features/chat/attachments';
import type { ToastInput } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthProvider';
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
  other: {
    id: string;
    name: string | null;
    avatar_path: string | null;
    is_official: boolean;
    product_name: string | null;
    band_label?: string | null;
  };
  last: { body: string; sender_id: string | null; deleted: boolean; has_media: boolean } | null;
  unread: number;
};

export type DmMessage = {
  id: string;
  thread_id: string;
  sender_id: string | null;
  body: string;
  quote_snapshot: {
    body: string;
    author_name: string | null;
    question: string;
    group_label: string;
  } | null;
  reply_to_id: string | null;
  reply_snapshot: {
    body: string;
    sender_id: string | null;
    sender_name: string | null;
    has_media: boolean;
    media_kind?: Media['kind'] | null;
  } | null;
  created_at: string;
  deleted_at: string | null;
  media: Media[];
  reactions: Record<string, string[]>;
};

export const THREADS_KEY = ['dm', 'threads'] as const;
export const BROADCAST_KEY = ['dm', 'broadcast'] as const;
export const BROADCAST_MEDIA_FOLDER = '00000000-0000-0000-0000-000000000001';
export const dmKey = (threadId: string) => ['dm', threadId] as const;

export type BroadcastDmRow = {
  id: string;
  sender_id: string;
  body: string;
  media: Media[];
  recipient_count: number;
  created_at: string;
};

export type BroadcastPreview = {
  recipient_count: number;
  broadcasts: BroadcastDmRow[];
};

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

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

export function useThreads() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: [...THREADS_KEY, userId],
    enabled: !!userId,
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
        .select(
          'id, thread_id, sender_id, body, quote_snapshot, reply_to_id, reply_snapshot, created_at, deleted_at',
        )
        .eq('thread_id', threadId)
        .order('created_at')
        .limit(500);
      if (error) throw error;
      const ids = (data ?? []).map((m) => m.id);
      if (!ids.length) return [];
      const [media, reactions] = await Promise.all([
        db
          .from('dm_media')
          .select(`dm_message_id, ${MEDIA_COLUMNS}`)
          .in('dm_message_id', ids)
          .order('sort'),
        db.from('dm_reactions').select('dm_message_id, user_id, emoji').in('dm_message_id', ids),
      ]);
      const mediaRows = (media.data ?? []) as unknown as (MediaRow & { dm_message_id: string })[];
      const toMedia = await signMedia(db, 'dm-media', mediaRows);
      return (data ?? []).map((m) => {
        const r: Record<string, string[]> = {};
        for (const x of reactions.data ?? [])
          if (x.dm_message_id === m.id) (r[x.emoji] ??= []).push(x.user_id);
        return {
          ...m,
          quote_snapshot: m.quote_snapshot as DmMessage['quote_snapshot'],
          reply_snapshot: m.reply_snapshot as DmMessage['reply_snapshot'],
          media: mediaRows.filter((x) => x.dm_message_id === m.id).map(toMedia),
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
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dm_messages', filter: `thread_id=eq.${threadId}` },
        refresh,
      )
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
export const reactDm = (id: string, emoji: string) =>
  call<boolean>('react_dm', { p_message: id, p_emoji: emoji });

export async function deleteDm(id: string) {
  const paths = await call<string[]>('delete_dm', { p_message: id });
  if (paths?.length) await need().storage.from('dm-media').remove(paths);
}

export async function sendDm(
  threadId: string,
  userId: string,
  body: string,
  files: Attachment[],
  quotedId?: string | null,
  replyToId?: string | null,
  upload?: UploadControl,
) {
  return sendWithAttachments('dm-media', `${threadId}/${userId}`, files, upload, (media) =>
    call<string>('send_dm', {
      p_thread: threadId,
      p_body: body,
      p_media: media,
      p_quoted: quotedId ?? null,
      p_reply_to: replyToId ?? null,
    }),
  );
}

type RawBroadcastPreview = {
  recipient_count: number;
  broadcasts: {
    id: string;
    sender_id: string;
    body: string;
    media: Partial<MediaRow>[];
    recipient_count: number;
    created_at: string;
  }[];
};

export function useBroadcastPreview(enabled = true) {
  const { userId, isAdmin } = useAuth();
  return useQuery({
    queryKey: [...BROADCAST_KEY, userId],
    enabled: enabled && !!userId && isAdmin,
    queryFn: async (): Promise<BroadcastPreview> => {
      const db = need();
      const raw = await call<RawBroadcastPreview>('admin_broadcast_preview', {});
      const rows = raw?.broadcasts ?? [];
      const allMedia: (MediaRow & { broadcast_id: string })[] = [];
      for (const b of rows) {
        const items = Array.isArray(b.media) ? b.media : [];
        items.forEach((m) => {
          allMedia.push({
            broadcast_id: b.id,
            kind: m.kind ?? 'image',
            path: m.path ?? null,
            mime: m.mime ?? null,
            width: m.width ?? null,
            height: m.height ?? null,
            name: m.name ?? null,
            size_bytes: m.size_bytes ?? null,
            duration_ms: m.duration_ms ?? null,
            poster_path: m.poster_path ?? null,
            url: m.url ?? null,
            preview_url: m.preview_url ?? null,
          });
        });
      }
      const toMedia = allMedia.length ? await signMedia(db, 'dm-media', allMedia) : null;
      return {
        recipient_count: raw?.recipient_count ?? 0,
        broadcasts: rows.map((b) => ({
          id: b.id,
          sender_id: b.sender_id,
          body: b.body,
          recipient_count: b.recipient_count,
          created_at: b.created_at,
          media: toMedia
            ? allMedia.filter((m) => m.broadcast_id === b.id).map(toMedia)
            : [],
        })),
      };
    },
  });
}

export async function sendBroadcastDm(
  userId: string,
  body: string,
  files: Attachment[],
  upload?: UploadControl,
) {
  return sendWithAttachments(
    'dm-media',
    `${BROADCAST_MEDIA_FOLDER}/${userId}`,
    files,
    upload,
    (media) =>
      call<{ id: string; recipient_count: number; created_at: string }>('admin_broadcast_dm', {
        p_body: body,
        p_media: media,
      }),
  );
}

export async function markDmRead(threadId: string, userId: string) {
  await need()
    .from('dm_participants')
    .update({ last_read_at: new Date().toISOString() })
    .eq('thread_id', threadId)
    .eq('user_id', userId);
}

export async function setDmState(
  threadId: string,
  userId: string,
  patch: { muted?: boolean; hidden?: boolean },
) {
  const { error } = await need()
    .from('dm_participants')
    .update(patch)
    .eq('thread_id', threadId)
    .eq('user_id', userId);
  if (error) throw error;
}

/** Toast for a failed DM open; Members get an upgrade action (D51). */
export function dmErrorToast(
  message: string | null | undefined,
  onUpgrade: () => void,
): ToastInput {
  if (message === 'dm_needs_pro') {
    return {
      message: 'Upgrade to Pro or Ultimate to connect directly with founders.',
      action: 'See plans',
      onAction: onUpgrade,
    };
  }
  return dmError(message);
}

export function dmError(message?: string | null): string {
  switch (message) {
    case 'cannot_dm':
      return 'You can\u2019t message this person.';
    case 'dm_needs_pro':
      return 'Upgrade to Pro or Ultimate to connect directly with founders.';
    case 'blocked_content':
      return 'That message has words we don\u2019t allow here.';
    case 'bad_reply':
      return 'That message can\u2019t be replied to.';
    case 'bad_quote':
      return 'That answer can\u2019t be quoted.';
    default:
      return attachmentError(message) ?? 'Something went wrong. Try again.';
  }
}
