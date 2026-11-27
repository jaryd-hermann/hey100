import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { BlurView } from 'expo-blur';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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
import { StatusBar } from 'expo-status-bar';

import { Glyph, glyphs } from '@/components/brand/Glyph';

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
import { AboveYouCarousel, answeredAbove } from '@/features/peek/AboveYouCarousel';
import { LADDER_KEY, useLadder } from '@/features/peek/useLadder';
import { useQueue } from '@/features/questions/api';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

type AnswerTarget = { id: string; date: string; text: string; asked_by?: string | null };

type Item =
  | { kind: 'day'; key: string; day: GroupDay }
  | { kind: 'message'; key: string; message: ChatMessage }
  | { kind: 'new'; key: string }
  | { kind: 'locked'; key: string; day: GroupDay }
  | { kind: 'today'; key: string; day: GroupDay }
  | { kind: 'ask'; key: string }
  | { kind: 'above'; key: string };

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
  const ladder = useLadder();
  const queue = useQueue(groupId);
  const above = useMemo(() => answeredAbove(ladder.data), [ladder.data]);
  const queued = queue.data?.items.length ?? 0;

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
    let abovePlaced = false;
    const cutoff = openedReadAt.current;
    for (const day of [...allDays].reverse()) {
      const isToday = day.date === s.today?.date;
      // Today's question lives in the header; the room below is either blurred or today's chat.
      if (isToday) {
        if (!day.readable) {
          out.push({ kind: 'locked', key: `l:${day.id}`, day });
          continue;
        }
        out.push({ kind: 'today', key: `t:${day.id}`, day });
        if (s.can_post) out.push({ kind: 'ask', key: 'ask' });
      } else {
        out.push({ kind: 'day', key: `d:${day.id}`, day });
        if (!day.readable) continue;
      }
      for (const m of byDay.get(day.id) ?? []) {
        if (!newPlaced && cutoff && m.author_id !== userId && m.created_at > cutoff) {
          out.push({ kind: 'new', key: 'new' });
          newPlaced = true;
        }
        out.push({ kind: 'message', key: m.id, message: m });
        if (
          isToday &&
          !abovePlaced &&
          above.length &&
          m.author_id === userId &&
          m.kind === 'answer'
        ) {
          out.push({ kind: 'above', key: 'above' });
          abovePlaced = true;
        }
      }
      if (isToday && day.readable && s.answered_today && !abovePlaced && above.length) {
        out.push({ kind: 'above', key: 'above' });
        abovePlaced = true;
      }
    }
    return out.reverse();
  }, [above.length, allDays, blocked, messages.data, reported, s, userId]);

  const newIndex = items.findIndex((i) => i.kind === 'new');
  const newCount =
    newIndex > 0 ? items.slice(0, newIndex).filter((i) => i.kind === 'message').length : 0;

  const list = useRef<FlatList<Item>>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [roomHeight, setRoomHeight] = useState(0);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) =>
      setScrolledUp(e.nativeEvent.contentOffset.y > 400),
    [],
  );

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
    [groupId, queryClient],
  );
  // Info and Ask are native form sheets; blur the room behind them until we're focused again.
  const [sheetOpen, setSheetOpen] = useState(false);
  useFocusEffect(useCallback(() => setSheetOpen(false), []));
  const openInfo = useCallback(() => {
    setSheetOpen(true);
    router.push({ pathname: '/group/[id]/info', params: { id: groupId } });
  }, [groupId, router]);
  const openAsk = useCallback(() => {
    setSheetOpen(true);
    router.push({ pathname: '/group/[id]/ask', params: { id: groupId } });
  }, [groupId, router]);

  if (!s) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#0E100F',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {state.isError ? (
          <Txt muted>Couldn&rsquo;t open this group.</Txt>
        ) : (
          <ActivityIndicator color={htg.yours} />
        )}
      </View>
    );
  }

  const answering: AnswerTarget | null =
    answerDay ?? (s.can_post && !s.answered_today && s.today ? s.today : null);
  const late = !!answerDay && answerDay.date !== s.today?.date;
  const headerDay: { date: string; text: string; asked_by?: string | null } | null =
    late && answerDay ? answerDay : (s.today ?? null);

  // [G1] Before you answer, the room is a dark sheet with rounded corners on the yellow screen.
  const locked = !late && !s.can_read_today;
  const send = async (
    body: string,
    files: Parameters<typeof postAnswer>[4],
    opts: { alsoInGroup: boolean },
  ) => {
    if (!userId) return;
    try {
      if (answering) {
        await postAnswer(groupId, userId, answering.id, body, files);
        setAnswerDay(null);
        void queryClient.invalidateQueries({ queryKey: LADDER_KEY });
      } else {
        await postMessage(groupId, userId, body, files, {
          quotedId: quote?.id ?? null,
          alsoInGroup: opts.alsoInGroup,
        });
        setQuote(null);
      }
      await refresh();
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      throw new Error(chatError(e instanceof Error ? e.message : null));
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: locked ? htg.yours : '#0E100F' }}>
      <StatusBar style="dark" />
      {/* Yellow top band with the day's question */}
      <View
        style={{
          backgroundColor: htg.yours,
          paddingTop: insets.top + 4,
          paddingBottom: 14,
          paddingHorizontal: 12,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityLabel="Back"
            style={{ padding: 4 }}
          >
            <Ionicons name="chevron-back" size={26} color={htg.yoursInk} />
          </Pressable>
          <Pressable
            style={{ flex: 1 }}
            onPress={openInfo}
            accessibilityRole="button"
            accessibilityLabel="Group info"
          >
            <Txt
              font="mono"
              size={18}
              weight={700}
              color={htg.yoursInk}
              numberOfLines={1}
              tracking={-0.4}
            >
              {s.label}
            </Txt>
            <Txt size={12.5} weight={500} color="rgba(17,17,17,0.7)">
              {s.member_count} founders · {formatMrr(s.combined_mrr_cents)} MRR
            </Txt>
          </Pressable>
          <Pressable
            onPress={openInfo}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: '#111',
              paddingHorizontal: 12,
              height: 32,
              borderRadius: 16,
            }}
            accessibilityLabel={`${s.peeks_today} peeks today`}
          >
            <Glyph source={glyphs.eye} size={15} color="#FFFFFF" />
            <Txt font="mono" size={12.5} weight={700} color="#FFFFFF">
              {s.peeks_today} {s.peeks_today === 1 ? 'peek' : 'peeks'}
            </Txt>
          </Pressable>
          <Pressable
            onPress={openInfo}
            accessibilityLabel="Group info"
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: '#111',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="ellipsis-horizontal" size={17} color="#FFFFFF" />
          </Pressable>
        </View>

        {headerDay ? (
          <View
            style={{
              backgroundColor: '#111111',
              borderRadius: 16,
              paddingHorizontal: 16,
              paddingVertical: 14,
              gap: 6,
            }}
          >
            <Txt font="mono" size={10.5} weight={700} color={htg.yours} tracking={1}>
              {dayLabel(headerDay.date, s.today?.date)}
            </Txt>
            <Txt
              font="mono"
              size={17}
              weight={500}
              color="#FFFFFF"
              lh={1.32}
              tracking={-0.3}
              numberOfLines={4}
            >
              {headerDay.text}
            </Txt>
            {headerDay.asked_by ? (
              <Txt size={12} color="#8E968F">
                Asked by {headerDay.asked_by}
              </Txt>
            ) : null}
          </View>
        ) : null}
      </View>

      <Animated.View
        style={{
          flex: 1,
          opacity: reveal,
          backgroundColor: '#0E100F',
          borderTopLeftRadius: locked ? 28 : 0,
          borderTopRightRadius: locked ? 28 : 0,
          overflow: 'hidden',
        }}
        onLayout={(e) => setRoomHeight(e.nativeEvent.layout.height)}
      >
        <FlatList
          ref={list}
          inverted
          data={items}
          keyExtractor={(i) => i.key}
          onScroll={onScroll}
          scrollEventThrottle={64}
          keyboardDismissMode="interactive"
          onEndReached={() =>
            days.hasNextPage && !days.isFetchingNextPage && void days.fetchNextPage()
          }
          onEndReachedThreshold={0.6}
          onScrollToIndexFailed={({ averageItemLength, index }) =>
            list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true })
          }
          ListFooterComponent={
            days.isFetchingNextPage ? (
              <ActivityIndicator color="#8E968F" style={{ margin: 16 }} />
            ) : null
          }
          contentContainerStyle={{ paddingVertical: 8 }}
          renderItem={({ item }) => {
            switch (item.kind) {
              case 'day':
                return (
                  <DayDivider
                    day={item.day}
                    today={s.today?.date}
                    onUnlock={
                      s.can_post && item.day.date !== s.today?.date
                        ? (d) => setAnswerDay(d)
                        : undefined
                    }
                  />
                );
              case 'locked':
                return <LockedRoom answers={s.answers_today} height={roomHeight} />;
              case 'today':
                return <TodaySeparator date={item.day.date} />;
              case 'new':
                return <NewDivider />;
              case 'ask':
                return <AskCard queued={queued} onPress={openAsk} />;
              case 'above':
                return <AboveYouCarousel rows={above} />;
              case 'message':
                return (
                  <MessageRow
                    message={item.message}
                    mine={item.message.author_id === userId}
                    myId={userId}
                    onLongPress={actions.openMenu}
                    onReact={actions.onReact}
                    onPressAuthor={(uid) =>
                      router.push({ pathname: '/u/[id]', params: { id: uid } })
                    }
                    onPressReplies={(m) =>
                      router.push({
                        pathname: '/group/[id]/thread/[messageId]',
                        params: { id: groupId, messageId: m.id },
                      })
                    }
                  />
                );
            }
          }}
        />

        {late ? (
          <BlurView
            intensity={28}
            tint="dark"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
        ) : null}

        {scrolledUp && !late ? (
          <Pressable
            onPress={() =>
              newIndex > 0 && newCount > 0
                ? list.current?.scrollToIndex({
                    index: newIndex,
                    viewPosition: 0.5,
                    animated: true,
                  })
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
          panel={late ? { onClose: () => setAnswerDay(null) } : null}
          context={
            answering
              ? null
              : quote
                ? {
                    label: `QUOTING ${quote.author?.name?.toUpperCase() ?? ''}`,
                    text: quote.body,
                    onClear: () => setQuote(null),
                  }
                : null
          }
          onSend={send}
          onIdea={openAsk}
          footer={
            late
              ? null
              : {
                  label: queued
                    ? `Vote on questions · ${queued} in queue ›`
                    : 'Vote on questions ›',
                  onPress: openAsk,
                }
          }
        />
      ) : (
        <View
          style={{
            padding: 16,
            paddingBottom: insets.bottom + 12,
            borderTopWidth: 1,
            borderTopColor: 'rgba(232,236,231,0.11)',
          }}
        >
          <Txt size={14} color="#8E968F" center>
            {s.is_member
              ? 'Your plan has lapsed. Renew to answer and chat.'
              : 'You\u2019re not a member of this group.'}
          </Txt>
        </View>
      )}

      {actions.sheets}
      {sheetOpen ? (
        <BlurView
          intensity={40}
          tint="dark"
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' }}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const STAND_IN = [0.62, 0.78, 0.5, 0.86, 0.58, 0.72, 0.66, 0.8, 0.54, 0.7];

/**
 * Today before you answer: the whole room shows stand-in bubbles under one blur
 * (never real answers, so nothing leaks), with the unlock chip on top.
 * Older days sit above it; scroll up to reach them.
 */
function LockedRoom({ answers, height }: { answers: number; height: number }) {
  return (
    <View
      style={{
        height: Math.max(height - 16, 320),
        overflow: 'hidden',
        paddingHorizontal: 14,
        paddingTop: 16,
        gap: 14,
      }}
    >
      {STAND_IN.map((w, i) => (
        <View key={i} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#3C3C3B' }} />
            <View
              style={{
                width: 70 + (i % 3) * 24,
                height: 10,
                borderRadius: 5,
                backgroundColor: '#2A2E2B',
              }}
            />
          </View>
          <View
            style={{
              marginLeft: 36,
              width: `${w * 88}%`,
              height: 34 + (i % 3) * 16,
              borderRadius: 16,
              backgroundColor: htg.otherBubble,
            }}
          />
        </View>
      ))}
      <BlurView
        intensity={34}
        tint="dark"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 7,
            paddingHorizontal: 18,
            height: 42,
            borderRadius: 21,
            backgroundColor: '#FFFFFF',
            shadowColor: '#000',
            shadowOpacity: 0.5,
            shadowRadius: 0,
            shadowOffset: { width: 0, height: 3 },
          }}
        >
          <Glyph source={glyphs.lockSolid} size={14} color="#111111" />
          <Txt size={14.5} weight={700} color="#111111">
            {answers > 0
              ? `${answers} ${answers === 1 ? 'answer' : 'answers'} · yours unlocks them`
              : 'Be the first to answer'}
          </Txt>
        </View>
      </View>
    </View>
  );
}

function TodaySeparator({ date }: { date: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
        paddingTop: 14,
        paddingBottom: 6,
      }}
    >
      <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(232,236,231,0.12)' }} />
      <Txt font="mono" size={10.5} weight={700} color="#8E968F" tracking={1}>
        {dayLabel(date, date)}
      </Txt>
      <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(232,236,231,0.12)' }} />
    </View>
  );
}

/** [R5] Dashed card under today's question: the queue for tomorrow. */
function AskCard({ queued, onPress }: { queued: number; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginHorizontal: 14,
        marginVertical: 6,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 14,
        backgroundColor: '#171A18',
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: 'rgba(255,255,0,0.5)',
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Ionicons name="bulb-outline" size={18} color="#FFFFFF" />
      <Txt size={13.5} weight={600} color="#FFFFFF" style={{ flex: 1 }}>
        Ask the group tomorrow
      </Txt>
      <Txt size={12} weight={600} color={htg.yours}>
        {queued ? `${queued} in queue ›` : 'Ask ›'}
      </Txt>
    </Pressable>
  );
}
