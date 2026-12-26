import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import { BLOCKS_KEY, blockUser, type ReportTarget } from '@/features/chat/api';
import type { UploadControl } from '@/features/chat/attachments';
import { Composer } from '@/features/chat/Composer';
import { MediaGrid, mediaLabel } from '@/features/chat/MediaView';
import { ReactionBar } from '@/features/chat/ReactionBar';
import {
  acceptDm,
  deleteDm,
  dmError,
  dmKey,
  markDmRead,
  reactDm,
  sendDm,
  setDmState,
  THREADS_KEY,
  useDmMessages,
  useDmRealtime,
  useThreads,
  type DmMessage,
} from '@/features/dms/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { useAfterDismiss } from '@/lib/afterDismiss';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';

/** [C8] DM, [J1] when the other side is Jaryd. `?quote=` opens with a group answer quoted. */
export default function DmScreen() {
  const { id, quote, quoteText } = useLocalSearchParams<{
    id: string;
    quote?: string;
    quoteText?: string;
  }>();
  const threadId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const threads = useThreads();
  const thread = threads.data?.find((t) => t.id === threadId);
  const messages = useDmMessages(threadId);
  useDmRealtime(threadId);

  const [quoted, setQuoted] = useState<{ id: string; text: string } | null>(
    quote ? { id: String(quote), text: String(quoteText ?? '') } : null,
  );
  const [replyTo, setReplyTo] = useState<DmMessage | null>(null);
  const [menuFor, setMenuFor] = useState<DmMessage | null>(null);
  const [options, setOptions] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ type: ReportTarget; id: string } | null>(null);
  const afterSheet = useAfterDismiss();
  const list = useRef<FlatList<DmMessage>>(null);

  const latest = messages.data?.[messages.data.length - 1]?.id;
  useEffect(() => {
    if (userId && thread && !thread.is_request) {
      void markDmRead(threadId, userId).then(() =>
        queryClient.invalidateQueries({ queryKey: THREADS_KEY }),
      );
    }
  }, [latest, queryClient, thread, threadId, userId]);

  const data = useMemo(() => [...(messages.data ?? [])].reverse(), [messages.data]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: dmKey(threadId) });
  const other = thread?.other;
  const nameOf = (senderId: string | null) =>
    senderId === userId ? 'You' : other?.name || 'Member';

  const send = async (body: string, files: Parameters<typeof sendDm>[3], upload: UploadControl) => {
    if (!userId) return;
    try {
      await sendDm(threadId, userId, body, files, quoted?.id, replyTo?.id, upload);
      setQuoted(null);
      setReplyTo(null);
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: THREADS_KEY })]);
    } catch (e) {
      throw new Error(dmError(e instanceof Error ? e.message : null));
    }
  };

  const block = () => {
    if (!other) return;
    Alert.alert(
      `Block ${other.name || 'this person'}?`,
      'You won\u2019t see their messages, and they can\u2019t DM you. They aren\u2019t told.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: () => {
            blockUser(other.id)
              .then(() =>
                Promise.all([
                  queryClient.invalidateQueries({ queryKey: BLOCKS_KEY }),
                  queryClient.invalidateQueries({ queryKey: THREADS_KEY }),
                ]),
              )
              .then(() => {
                toast('Blocked');
                router.back();
              })
              .catch(() => toast('Could not block. Try again.'));
          },
        },
      ],
    );
  };

  const hide = async () => {
    if (!userId) return;
    await setDmState(threadId, userId, { hidden: true });
    await queryClient.invalidateQueries({ queryKey: THREADS_KEY });
    router.back();
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingBottom: 10,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderBottomWidth: 1,
          borderBottomColor: c.line,
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={c.ink} />
        </Pressable>
        <Pressable
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
          disabled={!other}
          onPress={() => other && router.push({ pathname: '/u/[id]', params: { id: other.id } })}
        >
          <Avatar name={other?.name} path={other?.avatar_path} seed={other?.id} size={34} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Txt size={16} weight={700} numberOfLines={1}>
                {other?.name || 'Member'}
              </Txt>
              {other?.is_official ? (
                <Ionicons name="checkmark-circle" size={15} color={tc(htg.verified, 'fg')} />
              ) : null}
            </View>
            <Txt size={12.5} muted numberOfLines={1}>
              {other?.is_official
                ? 'founder, htg.chat'
                : [
                    other?.band_label
                      ? other.band_label.startsWith('$')
                        ? `${other.band_label} MRR`
                        : other.band_label
                      : null,
                    other?.product_name ? `building ${other.product_name}` : null,
                  ]
                    .filter(Boolean)
                    .join(' \u00B7 ')}
            </Txt>
          </View>
        </Pressable>
        <Pressable
          onPress={() => setOptions(true)}
          hitSlop={10}
          accessibilityLabel="Conversation options"
          style={{ padding: 4 }}
        >
          <Ionicons name="ellipsis-horizontal" size={22} color={c.ink} />
        </Pressable>
      </View>

      {messages.isLoading ? (
        <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          ref={list}
          inverted
          data={data}
          keyExtractor={(m) => m.id}
          keyboardDismissMode="interactive"
          contentContainerStyle={{ padding: 12, gap: 6 }}
          renderItem={({ item }) => (
            <Bubble
              message={item}
              mine={item.sender_id === userId}
              myId={userId}
              senderName={nameOf(item.sender_id)}
              replyName={
                item.reply_snapshot
                  ? item.reply_snapshot.sender_id === userId
                    ? 'You'
                    : item.reply_snapshot.sender_name || other?.name || 'Member'
                  : null
              }
              onLongPress={() => {
                if (item.deleted_at) return;
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                setMenuFor(item);
              }}
              onReact={(emoji) => void reactDm(item.id, emoji).then(refresh)}
            />
          )}
        />
      )}

      {thread?.is_request ? (
        <View
          style={{
            padding: 16,
            paddingBottom: insets.bottom + 12,
            gap: 12,
            borderTopWidth: 1,
            borderTopColor: c.line,
          }}
        >
          <Txt size={14.5} center lh={1.4}>
            {other?.name || 'Someone'} from your group wants to message you. They won&rsquo;t know
            you&rsquo;ve seen this until you reply.
          </Txt>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SmallButton label="Block" danger onPress={block} />
            <SmallButton label="Delete" onPress={() => void hide()} />
            <SmallButton
              label="Accept"
              primary
              onPress={() =>
                void acceptDm(threadId).then(() =>
                  queryClient.invalidateQueries({ queryKey: THREADS_KEY }),
                )
              }
            />
          </View>
        </View>
      ) : (
        <Composer
          mode="dm"
          context={
            replyTo
              ? {
                  label: `REPLYING TO ${nameOf(replyTo.sender_id).toUpperCase()}`,
                  text: replyTo.body || mediaLabel(replyTo.media[0]?.kind),
                  onClear: () => setReplyTo(null),
                }
              : quoted
                ? { label: 'QUOTING AN ANSWER', text: quoted.text, onClear: () => setQuoted(null) }
                : null
          }
          onSend={(body, files, opts) => send(body, files, opts.upload)}
          videoNotes
        />
      )}

      <Sheet visible={!!menuFor} onClose={() => setMenuFor(null)} onClosed={afterSheet.flush}>
        {menuFor ? (
          <View style={{ gap: 14 }}>
            <ReactionBar
              active={(emoji) => !!userId && (menuFor.reactions[emoji] ?? []).includes(userId)}
              onPick={(emoji) => {
                const m = menuFor;
                setMenuFor(null);
                void reactDm(m.id, emoji).then(refresh);
              }}
            />
            <View style={{ borderRadius: 16, backgroundColor: c.raised, overflow: 'hidden' }}>
              {!thread?.is_request ? (
                <MenuRow
                  icon="arrow-undo-outline"
                  label="Reply"
                  onPress={() => {
                    setReplyTo(menuFor);
                    setQuoted(null);
                    setMenuFor(null);
                  }}
                />
              ) : null}
              {menuFor.body ? (
                <MenuRow
                  icon="copy-outline"
                  label="Copy"
                  onPress={() => {
                    void Clipboard.setStringAsync(menuFor.body);
                    setMenuFor(null);
                  }}
                />
              ) : null}
              {menuFor.sender_id === userId ? (
                <MenuRow
                  icon="trash-outline"
                  label="Delete"
                  danger
                  onPress={() => {
                    const m = menuFor;
                    setMenuFor(null);
                    void deleteDm(m.id).then(refresh);
                  }}
                />
              ) : (
                <MenuRow
                  icon="flag-outline"
                  label="Report"
                  danger
                  onPress={() => {
                    const m = menuFor;
                    setMenuFor(null);
                    afterSheet.later(() => setReportTarget({ type: 'dm_message', id: m.id }));
                  }}
                />
              )}
            </View>
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={options} onClose={() => setOptions(false)} onClosed={afterSheet.flush}>
        <View style={{ borderRadius: 16, backgroundColor: c.raised, overflow: 'hidden' }}>
          <MenuRow
            icon={thread?.muted ? 'notifications-outline' : 'notifications-off-outline'}
            label={thread?.muted ? 'Unmute' : 'Mute'}
            onPress={() => {
              setOptions(false);
              if (userId)
                void setDmState(threadId, userId, { muted: !thread?.muted }).then(() =>
                  queryClient.invalidateQueries({ queryKey: THREADS_KEY }),
                );
            }}
          />
          {!other?.is_official ? (
            <>
              <MenuRow
                icon="flag-outline"
                label="Report"
                danger
                onPress={() => {
                  setOptions(false);
                  if (other)
                    afterSheet.later(() => setReportTarget({ type: 'user', id: other.id }));
                }}
              />
              <MenuRow
                icon="hand-left-outline"
                label="Block"
                danger
                onPress={() => {
                  setOptions(false);
                  afterSheet.later(block);
                }}
              />
            </>
          ) : null}
        </View>
      </Sheet>

      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </KeyboardAvoidingView>
  );
}

function Bubble({
  message: m,
  mine,
  myId,
  senderName,
  replyName,
  onLongPress,
  onReact,
}: {
  message: DmMessage;
  mine: boolean;
  myId: string | null;
  senderName: string;
  replyName: string | null;
  onLongPress: () => void;
  onReact: (emoji: string) => void;
}) {
  const { isDark } = useTheme();
  const reactions = Object.entries(m.reactions);
  // A lone video note sits on the background, like Telegram, not inside a bubble.
  const bare =
    !!m.deleted_at ||
    (!m.body &&
      !m.reply_snapshot &&
      !m.quote_snapshot &&
      m.media.length > 0 &&
      m.media.every((x) => x.kind === 'video_note'));
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>
      <Pressable
        onLongPress={onLongPress}
        delayLongPress={280}
        style={{
          maxWidth: '82%',
          backgroundColor: bare
            ? 'transparent'
            : mine
              ? isDark
                ? htg.mineBubble
                : '#2E5CFF'
              : tc(htg.otherBubble, 'bg'),
          borderRadius: 18,
          paddingHorizontal: bare ? 0 : 14,
          paddingVertical: bare ? 0 : 10,
          gap: 8,
        }}
      >
        {m.deleted_at ? (
          <Txt size={14} color={tc('#8E968F', 'fg')} style={{ fontStyle: 'italic' }}>
            Message removed
          </Txt>
        ) : (
          <>
            {m.reply_snapshot ? (
              <View
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: mine
                    ? isDark
                      ? 'rgba(0,0,0,0.35)'
                      : 'rgba(255,255,255,0.65)'
                    : tc('#E8ECE7', 'line'),
                  backgroundColor: mine
                    ? isDark
                      ? 'rgba(0,0,0,0.06)'
                      : 'rgba(255,255,255,0.14)'
                    : tc('rgba(255,255,255,0.06)', 'bg'),
                  borderRadius: 8,
                  paddingVertical: 6,
                  paddingHorizontal: 8,
                  gap: 2,
                }}
              >
                <Txt
                  size={12}
                  weight={700}
                  color={mine ? (isDark ? '#333' : '#FFFFFF') : tc('#E8ECE7', 'fg')}
                >
                  {replyName}
                </Txt>
                <Txt
                  size={13}
                  color={mine ? (isDark ? '#555' : 'rgba(255,255,255,0.85)') : tc('#C9CEC8', 'fg')}
                  numberOfLines={2}
                >
                  {m.reply_snapshot.body ||
                    (m.reply_snapshot.has_media
                      ? mediaLabel(m.reply_snapshot.media_kind)
                      : 'Message')}
                </Txt>
              </View>
            ) : null}
            {m.quote_snapshot ? (
              <View
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: tc(htg.verified, 'line'),
                  paddingLeft: 8,
                  gap: 2,
                }}
              >
                <Txt
                  font="mono"
                  size={10}
                  weight={700}
                  color={mine ? (isDark ? '#555' : '#FFFFFF') : tc('#C9CEC8', 'fg')}
                >
                  {m.quote_snapshot.author_name ?? 'Member'} · {m.quote_snapshot.group_label}
                </Txt>
                <Txt
                  size={13}
                  color={mine ? (isDark ? '#555' : 'rgba(255,255,255,0.88)') : tc('#C9CEC8', 'fg')}
                  numberOfLines={3}
                >
                  {m.quote_snapshot.body}
                </Txt>
              </View>
            ) : null}
            {m.media.length ? (
              <MediaGrid
                media={m.media}
                mine={mine}
                sender={senderName}
                sentAt={m.created_at}
                onLongPress={onLongPress}
              />
            ) : null}
            {m.body ? (
              <Txt
                size={15.5}
                lh={1.4}
                color={mine ? (isDark ? htg.mineInk : '#FFFFFF') : tc('#FFFFFF', 'fg')}
                selectable
              >
                {m.body}
              </Txt>
            ) : null}
          </>
        )}
      </Pressable>
      {reactions.length ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {reactions.map(([emoji, users]) => (
            <Pressable
              key={emoji}
              onPress={() => onReact(emoji)}
              style={{
                flexDirection: 'row',
                gap: 4,
                alignItems: 'center',
                paddingHorizontal: 8,
                height: 24,
                borderRadius: 12,
                backgroundColor:
                  myId && users.includes(myId)
                    ? tc('rgba(255,255,0,0.16)', 'bg')
                    : tc('#171A18', 'bg'),
              }}
            >
              <Txt size={12}>{emoji}</Txt>
              <Txt font="mono" size={11} weight={600}>
                {users.length}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function MenuRow({
  icon,
  label,
  danger,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  danger?: boolean;
  onPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        height: 50,
      }}
    >
      <Ionicons name={icon} size={19} color={danger ? c.danger : c.ink} />
      <Txt size={15.5} color={danger ? c.danger : c.ink}>
        {label}
      </Txt>
    </Pressable>
  );
}

function SmallButton({
  label,
  primary,
  danger,
  onPress,
}: {
  label: string;
  primary?: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        flex: 1,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: primary ? tc('#FFFFFF', 'bg') : c.raised,
      }}
    >
      <Txt size={15} weight={700} color={primary ? tc('#111', 'fg') : danger ? c.danger : c.ink}>
        {label}
      </Txt>
    </Pressable>
  );
}
