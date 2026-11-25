import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { BlurView } from 'expo-blur';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  chatError,
  groupKey,
  markRead,
  postAnswer,
  postMessage,
  useBlockedIds,
  useDayMessages,
  useGroupDays,
  useGroupRealtime,
  useGroupState,
  useReportedIds,
  type ChatMessage,
  type GroupDay,
} from '@/features/chat/api';
import { Composer } from '@/features/chat/Composer';
import { DayDivider, dayLabel, NewDivider } from '@/features/chat/DayDivider';
import { MessageRow } from '@/features/chat/MessageRow';
import { useMessageActions } from '@/features/chat/useMessageActions';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

type AnswerTarget = { id: string; date: string; text: string };

type Item =
  | { kind: 'day'; key: string; day: GroupDay }
  | { kind: 'message'; key: string; message: ChatMessage }
  | { kind: 'new'; key: string }
  | { kind: 'locked'; key: string; day: GroupDay };

/** [G1][G2][R5][R6] Your group, member mode. */
export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { userId } = useAuth();

  const state = useGroupState(groupId);
  const s = state.data;
  const days = useGroupDays(groupId, !!s);
  const allDays = useMemo(() => (days.data?.pages ?? []).flat(), [days.data]);
  const readableIds = useMemo(() => allDays.filter((d) => d.readable).map((d) => d.id), [allDays]);
  const messages = useDayMessages(groupId, readableIds);
  const blocked = useBlockedIds();
  const reported = useReportedIds();

  useGroupRealtime(groupId, !!s?.is_member);

  // Where the NEW divider sits: last read when the screen opened.
  const openedReadAt = useRef<string | null | undefined>(undefined);
  if (openedReadAt.current === undefined && s) openedReadAt.current = s.last_read_at;

  const [answerDay, setAnswerDay] = useState<AnswerTarget | null>(null);
  const [quote, setQuote] = useState<ChatMessage | null>(null);

  const actions = useMessageActions({
    groupId,
    myId: userId,
    canReact: !!s?.can_post,
    onQuote: setQuote,
  });

  // Read cursor follows what arrives while the room is open.
  const latest = messages.data?.[messages.data.length - 1]?.created_at;
  useEffect(() => {
    if (userId && s?.is_member && s.can_read_today) void markRead(groupId, userId);
  }, [groupId, latest, s?.can_read_today, s?.is_member, userId]);

  // Short reveal when today unlocks.
  const reveal = useRef(new Animated.Value(1)).current;
  const wasLocked = useRef<boolean | null>(null);
  useEffect(() => {
    if (!s) return;
    if (wasLocked.current && s.can_read_today) {
      reveal.setValue(0);
      Animated.timing(reveal, { toValue: 1, duration: 420, useNativeDriver: true }).start();
    }
    wasLocked.current = !s.can_read_today;
  }, [reveal, s]);

  const items = useMemo<Item[]>(() => {
    if (!s) return [];
    const byDay = new Map<string, ChatMessage[]>();
    for (const m of messages.data ?? []) {
      if (m.author_id && m.author_id !== userId && blocked.has(m.author_id)) continue;
      if (reported.has(m.id)) continue;
      const list = byDay.get(m.day_question_id ?? '') ?? [];
      list.push(m);
      byDay.set(m.day_question_id ?? '', list);
    }
    const out: Item[] = [];
    let newPlaced = false;
    const cutoff = openedReadAt.current;
    for (const day of [...allDays].reverse()) {
      out.push({ kind: 'day', key: `d:${day.id}`, day });
      if (!day.readable) {
        if (day.date === s.today?.date) out.push({ kind: 'locked', key: `l:${day.id}`, day });
        continue;
      }
      for (const m of byDay.get(day.id) ?? []) {
        if (!newPlaced && cutoff && m.author_id !== userId && m.created_at > cutoff) {
          out.push({ kind: 'new', key: 'new' });
          newPlaced = true;
        }
        out.push({ kind: 'message', key: m.id, message: m });
      }
    }
    return out.reverse();
  }, [allDays, blocked, messages.data, reported, s, userId]);

  const newIndex = items.findIndex((i) => i.kind === 'new');
  const newCount = newIndex > 0 ? items.slice(0, newIndex).filter((i) => i.kind === 'message').length : 0;

  const list = useRef<FlatList<Item>>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => setScrolledUp(e.nativeEvent.contentOffset.y > 400), []);

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: groupKey(groupId) }), [groupId, queryClient]);
  const openAsk = useCallback(() => router.push({ pathname: '/group/[id]/ask', params: { id: groupId } }), [groupId, router]);

  if (!s) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0E100F', alignItems: 'center', justifyContent: 'center' }}>
        {state.isError ? (
          <Txt muted>Couldn&rsquo;t open this group.</Txt>
        ) : (
          <ActivityIndicator color={htg.yours} />
        )}
      </View>
    );
  }

  const answering: AnswerTarget | null = answerDay ?? (s.can_post && !s.answered_today && s.today ? s.today : null);
  const late = !!answerDay && answerDay.date !== s.today?.date;

  const send = async (body: string, files: Parameters<typeof postAnswer>[4], opts: { alsoInGroup: boolean }) => {
    if (!userId) return;
    try {
      if (answering) {
        await postAnswer(groupId, userId, answering.id, body, files);
        setAnswerDay(null);
      } else {
        await postMessage(groupId, userId, body, files, { quotedId: quote?.id ?? null, alsoInGroup: opts.alsoInGroup });
        setQuote(null);
      }
      await refresh();
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      throw new Error(chatError(e instanceof Error ? e.message : null));
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#0E100F' }}>
      {/* Yellow top band */}
      <View style={{ backgroundColor: htg.yours, paddingTop: insets.top + 4, paddingBottom: 12, paddingHorizontal: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back" style={{ padding: 4 }}>
            <Ionicons name="chevron-back" size={26} color={htg.yoursInk} />
          </Pressable>
          <Pressable
            style={{ flex: 1 }}
            onPress={() => router.push({ pathname: '/group/[id]/info', params: { id: groupId } })}
            accessibilityRole="button"
            accessibilityLabel="Group info"
          >
            <Txt font="mono" size={18} weight={700} color={htg.yoursInk} numberOfLines={1} tracking={-0.4}>
              {s.label}
            </Txt>
            <Txt size={12.5} weight={500} color="rgba(17,17,17,0.7)">
              {s.member_count} founders · {formatMrr(s.combined_mrr_cents)} MRR
            </Txt>
          </Pressable>
          <Pressable
            onPress={() => router.push({ pathname: '/group/[id]/info', params: { id: groupId } })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#111', paddingHorizontal: 10, height: 28, borderRadius: 14 }}
            accessibilityLabel={`${s.peeks_today} peeks today`}
          >
            <Ionicons name="eye" size={13} color={htg.yours} />
            <Txt font="mono" size={12} weight={700} color={htg.yours}>
              {s.peeks_today}
            </Txt>
          </Pressable>
        </View>
      </View>

      {/* Pinned question */}
      {s.today ? (
        <View style={{ backgroundColor: '#000', paddingHorizontal: 16, paddingVertical: 12, gap: 4, borderBottomWidth: 1, borderBottomColor: 'rgba(232,236,231,0.11)' }}>
          <Txt font="mono" size={10.5} weight={700} color={htg.yours} tracking={1}>
            {dayLabel(s.today.date, s.today.date)}
          </Txt>
          <Txt font="mono" size={15} weight={500} color="#FFFFFF" lh={1.3} numberOfLines={3}>
            {s.today.text}
          </Txt>
          {s.today.asked_by ? (
            <Txt size={12} color="#8E968F">
              Asked by {s.today.asked_by}
            </Txt>
          ) : null}
          {s.can_post && s.can_read_today ? (
            <Pressable onPress={openAsk} hitSlop={6} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingTop: 4 }}>
              <Ionicons name="bulb-outline" size={13} color={htg.yours} />
              <Txt size={12.5} weight={600} color={htg.yours}>
                Ask the group tomorrow ›
              </Txt>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <Animated.View style={{ flex: 1, opacity: reveal }}>
        <FlatList
          ref={list}
          inverted
          data={items}
          keyExtractor={(i) => i.key}
          onScroll={onScroll}
          scrollEventThrottle={64}
          keyboardDismissMode="interactive"
          onEndReached={() => days.hasNextPage && !days.isFetchingNextPage && void days.fetchNextPage()}
          onEndReachedThreshold={0.6}
          onScrollToIndexFailed={({ averageItemLength, index }) =>
            list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true })
          }
          ListFooterComponent={days.isFetchingNextPage ? <ActivityIndicator color="#8E968F" style={{ margin: 16 }} /> : null}
          contentContainerStyle={{ paddingVertical: 8 }}
          renderItem={({ item }) => {
            switch (item.kind) {
              case 'day':
                return (
                  <DayDivider
                    day={item.day}
                    today={s.today?.date}
                    onUnlock={s.can_post && item.day.date !== s.today?.date ? (d) => setAnswerDay(d) : undefined}
                  />
                );
              case 'locked':
                return <LockedRoom answers={s.answers_today} />;
              case 'new':
                return <NewDivider />;
              case 'message':
                return (
                  <MessageRow
                    message={item.message}
                    mine={item.message.author_id === userId}
                    myId={userId}
                    highlighted={actions.selectedId === item.message.id}
                    onLongPress={actions.openMenu}
                    onReact={actions.onReact}
                    onPressAuthor={(uid) => router.push({ pathname: '/u/[id]', params: { id: uid } })}
                    onPressReplies={(m) => router.push({ pathname: '/group/[id]/thread/[messageId]', params: { id: groupId, messageId: m.id } })}
                  />
                );
            }
          }}
        />

        {scrolledUp ? (
          <Pressable
            onPress={() =>
              newIndex > 0 && newCount > 0
                ? list.current?.scrollToIndex({ index: newIndex, viewPosition: 0.5, animated: true })
                : list.current?.scrollToOffset({ offset: 0, animated: true })
            }
            style={{
              position: 'absolute',
              bottom: 12,
              alignSelf: 'center',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: htg.idle,
              paddingHorizontal: 14,
              height: 34,
              borderRadius: 17,
            }}
          >
            <Txt size={13.5} weight={700} color="#FFFFFF">
              {newCount > 0 ? `${newCount} new` : 'Latest'}
            </Txt>
            <Ionicons name="arrow-down" size={14} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </Animated.View>

      {s.can_post ? (
        <Composer
          key={answering ? `a:${answering.id}` : 'chat'}
          mode={answering ? 'answer' : 'chat'}
          context={
            answering
              ? late
                ? { label: `ANSWERING LATE · ${dayLabel(answering.date)}`, text: answering.text, onClear: () => setAnswerDay(null) }
                : null
              : quote
                ? { label: `QUOTING ${quote.author?.name?.toUpperCase() ?? ''}`, text: quote.body, onClear: () => setQuote(null) }
                : null
          }
          onSend={send}
          onIdea={openAsk}
        />
      ) : (
        <View style={{ padding: 16, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderTopColor: 'rgba(232,236,231,0.11)' }}>
          <Txt size={14} color="#8E968F" center>
            {s.is_member ? 'Your plan has lapsed. Renew to answer and chat.' : 'You\u2019re not a member of this group.'}
          </Txt>
        </View>
      )}

      {actions.sheets}
    </KeyboardAvoidingView>
  );
}

/** Stand-in bubbles under a blur: never real answers, so nothing leaks. */
function LockedRoom({ answers }: { answers: number }) {
  return (
    <View style={{ marginHorizontal: 14, marginVertical: 8, borderRadius: 18, overflow: 'hidden', backgroundColor: '#171A18', padding: 14, gap: 10 }}>
      {[0.82, 0.6, 0.9, 0.55, 0.74].map((w, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#3C3C3B' }} />
          <View style={{ width: `${w * 100}%`, height: 36 + (i % 3) * 18, borderRadius: 16, backgroundColor: htg.otherBubble }} />
        </View>
      ))}
      <BlurView intensity={30} tint="dark" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: htg.yours }}>
          <Ionicons name="lock-closed" size={13} color={htg.yoursInk} />
          <Txt size={13.5} weight={700} color={htg.yoursInk}>
            {answers > 0 ? `${answers} answers · yours unlocks them` : 'Be the first to answer'}
          </Txt>
        </View>
      </View>
    </View>
  );
}
