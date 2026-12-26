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
import { setStatusBarStyle } from 'expo-status-bar';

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
  type UploadControl,
} from '@/features/chat/api';
import { Composer } from '@/features/chat/Composer';
import { LockedRoom } from '@/features/chat/LockedRoom';
import { DayDivider, dayLabel, NewDivider, TodayCard } from '@/features/chat/DayDivider';
import { MessageRow } from '@/features/chat/MessageRow';
import { PollComposer } from '@/features/chat/PollComposer';
import { createPoll, type NewPoll } from '@/features/chat/polls';
import { useMessageActions } from '@/features/chat/useMessageActions';
import { AboveYouCarousel, answeredAbove } from '@/features/peek/AboveYouCarousel';
import { formatMoney } from '@/features/bounties/api';
import { useGroupPool, useGroupRecaps } from '@/features/peekPool/api';
import { PoolChip } from '@/features/peekPool/parts';
import { RecapCard } from '@/features/peekPool/RecapCard';
import { PeekScreen } from '@/features/peek/PeekScreen';
import { LADDER_KEY, useLadder } from '@/features/peek/useLadder';
import { useQueue } from '@/features/questions/api';
import { formatXp } from '@/features/revenue/api';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';
import { colorTheme, onYours, tc } from '@/theme/color';
import { statusBarFor, useTheme } from '@/theme/ThemeProvider';

type AnswerTarget = { id: string; date: string; text: string; asked_by?: string | null };

type Item =
  | { kind: 'day'; key: string; day: GroupDay }
  | { kind: 'message'; key: string; message: ChatMessage }
  | { kind: 'new'; key: string }
  | { kind: 'locked'; key: string; day: GroupDay }
  | { kind: 'today'; key: string; day: GroupDay }
  | { kind: 'ask'; key: string }
  | { kind: 'above'; key: string }
  | { kind: 'recap'; key: string }
  | { kind: 'pool'; key: string };

/** [G1][G2][R5][R6] Your group, member mode. */
export default function GroupScreen() {
  const { isDark } = useTheme();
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

  const poolFlag = useFlag('peek_pool');
  const groupPool = useGroupPool(groupId, poolFlag && !!s?.is_member);
  const recaps = useGroupRecaps(groupId, poolFlag && !!s?.is_member);
  const pool = poolFlag ? groupPool.data : null;
  const recap = useMemo(() => {
    const latest = recaps.data?.[0];
    if (!poolFlag || !latest) return null;
    return Date.now() - new Date(latest.created_at).getTime() < 7 * 86_400_000 ? latest : null;
  }, [poolFlag, recaps.data]);

  // Where the NEW divider sits: last read when the screen opened.
  const openedReadAt = useRef<string | null | undefined>(undefined);
  if (openedReadAt.current === undefined && s) openedReadAt.current = s.last_read_at;

  const [answerDay, setAnswerDay] = useState<AnswerTarget | null>(null);
  const [quote, setQuote] = useState<ChatMessage | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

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
      // Before you answer, today's question lives in the header over a blurred room; after, it's a card in the feed.
      if (isToday) {
        if (!day.readable) {
          out.push({ kind: 'locked', key: `l:${day.id}`, day });
          continue;
        }
        out.push({ kind: 'today', key: `t:${day.id}`, day });
        if (recap) out.push({ kind: 'recap', key: 'recap' });
        if (pool && pool.peekers > 0) out.push({ kind: 'pool', key: 'pool' });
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
  }, [above.length, allDays, blocked, messages.data, pool, recap, reported, s, userId]);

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
  const [polling, setPolling] = useState(false);
  useFocusEffect(useCallback(() => setSheetOpen(false), []));
  // Focus-scoped on purpose: a mounted <StatusBar> keeps winning while screens are pushed above it.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle(isDark ? 'dark' : 'light');
      return () => setStatusBarStyle(statusBarFor(colorTheme()));
    }, [isDark]),
  );
  const openThread = (messageId: string) =>
    router.push({ pathname: '/group/[id]/thread/[messageId]', params: { id: groupId, messageId } });

  // Quotes jump to the original in the room; a thread reply's answer opens the thread if it's further back.
  const jumpToQuote = (m: ChatMessage) => {
    const target = m.quoted?.id;
    if (!target) return;
    const index = items.findIndex((i) => i.kind === 'message' && i.message.id === target);
    if (index < 0) {
      if (m.kind === 'thread_reply' && m.parent_id) openThread(m.parent_id);
      return;
    }
    list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    setFlash(target);
    setTimeout(() => setFlash((f) => (f === target ? null : f)), 1600);
  };

  const openInfo = useCallback(() => {
    setSheetOpen(true);
    router.push({ pathname: '/group/[id]/info', params: { id: groupId } });
  }, [groupId, router]);
  const openAsk = useCallback(() => {
    setSheetOpen(true);
    router.push({ pathname: '/group/[id]/ask', params: { id: groupId } });
  }, [groupId, router]);
  const openPool = useCallback(
    () => router.dismissTo({ pathname: '/(tabs)/earn', params: { tab: 'pool', group: groupId } }),
    [groupId, router],
  );
  const openDay = useCallback(
    (date: string) =>
      router.push({ pathname: '/group/[id]/day/[date]', params: { id: groupId, date } }),
    [groupId, router],
  );

  if (!s) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: tc('#0E100F', 'bg'),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {state.isError ? (
          <Txt muted>Couldn&rsquo;t open this group.</Txt>
        ) : (
          <ActivityIndicator color={tc(htg.yours, 'fg')} />
        )}
      </View>
    );
  }

  // [P1][P2] A group above you.
  if (!s.is_member && s.peek && s.peek.state !== 'not_above') {
    return <PeekScreen state={s} />;
  }

  const answering: AnswerTarget | null =
    answerDay ?? (s.can_post && !s.answered_today && s.today ? s.today : null);
  const late = !!answerDay && answerDay.date !== s.today?.date;
  const headerDay: { date: string; text: string; asked_by?: string | null } | null =
    late && answerDay ? answerDay : !s.can_read_today ? (s.today ?? null) : null;

  // [G1] Before you answer, the room is a dark sheet with rounded corners on the yellow screen.
  const locked = !late && !s.can_read_today;
  const send = async (
    body: string,
    files: Parameters<typeof postAnswer>[4],
    opts: { alsoInGroup: boolean; upload: UploadControl },
  ) => {
    if (!userId) return;
    try {
      if (answering) {
        await postAnswer(groupId, userId, answering.id, body, files, opts.upload);
        setAnswerDay(null);
        void queryClient.invalidateQueries({ queryKey: LADDER_KEY });
      } else {
        await postMessage(groupId, userId, body, files, {
          quotedId: quote?.id ?? null,
          alsoInGroup: opts.alsoInGroup,
          upload: opts.upload,
        });
        setQuote(null);
      }
      await refresh();
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      throw new Error(chatError(e instanceof Error ? e.message : null));
    }
  };

  const submitPoll = async (poll: NewPoll) => {
    try {
      await createPoll(groupId, poll);
    } catch (e) {
      throw new Error(chatError(e instanceof Error ? e.message : null));
    }
    await refresh();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ flex: 1, backgroundColor: locked ? tc(htg.yours, 'bg') : tc('#0E100F', 'bg') }}
    >
      {/* Yellow top band with the day's question */}
      <View
        style={{
          backgroundColor: tc(htg.yours, 'bg'),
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
            <Ionicons name="chevron-back" size={26} color={onYours(htg.yoursInk)} />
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
              color={onYours(htg.yoursInk)}
              numberOfLines={1}
              tracking={-0.4}
            >
              {s.label}
            </Txt>
            <Txt size={12.5} weight={500} color={onYours('rgba(17,17,17,0.7)', 'rgba(255,255,255,0.78)')}>
              {s.member_count} founders · {formatXp(s.combined_mrr_cents)} XP
            </Txt>
          </Pressable>
          {pool ? (
            <PoolChip cents={formatMoney(pool.pool_cents)} onPress={openPool} />
          ) : (
            <Pressable
              onPress={poolFlag ? openPool : openInfo}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: tc('#111', 'bg'),
                paddingHorizontal: 12,
                height: 32,
                borderRadius: 16,
              }}
              accessibilityLabel={`${s.peeks_total} peeks all time`}
            >
              <Glyph source={glyphs.eye} size={15} color={tc('#FFFFFF', 'fg')} />
              <Txt font="mono" size={12.5} weight={700} color={tc('#FFFFFF', 'fg')}>
                {s.peeks_total} {s.peeks_total === 1 ? 'peek' : 'peeks'}
              </Txt>
            </Pressable>
          )}
          <Pressable
            onPress={openInfo}
            accessibilityLabel="Group info"
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: tc('#111', 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="ellipsis-horizontal" size={17} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
        </View>

        {headerDay ? (
          <View
            style={{
              backgroundColor: tc('#111111', 'bg'),
              borderRadius: 16,
              paddingHorizontal: 16,
              paddingVertical: 14,
              gap: 6,
            }}
          >
            <Txt font="mono" size={10.5} weight={700} color={tc(htg.yours, 'fg')} tracking={1}>
              {dayLabel(headerDay.date, s.today?.date)}
            </Txt>
            <Txt
              font="mono"
              size={17}
              weight={500}
              color={tc('#FFFFFF', 'fg')}
              lh={1.32}
              tracking={-0.3}
              numberOfLines={4}
            >
              {headerDay.text}
            </Txt>
            {headerDay.asked_by ? (
              <Txt size={12} color={tc('#8E968F', 'fg')}>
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
          backgroundColor: tc('#0E100F', 'bg'),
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
              <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ margin: 16 }} />
            ) : null
          }
          contentContainerStyle={{ paddingVertical: locked ? 0 : 8 }}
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
                    onOpen={(d) => openDay(d.date)}
                  />
                );
              case 'locked':
                return (
                  <LockedRoom
                    height={roomHeight}
                    label={
                      s.answers_today > 0
                        ? `${s.answers_today} ${s.answers_today === 1 ? 'answer' : 'answers'} · yours unlocks them`
                        : 'Be the first to answer'
                    }
                  />
                );
              case 'today':
                return (
                  <TodayCard
                    day={item.day}
                    today={s.today?.date}
                    onPress={() => openDay(item.day.date)}
                  />
                );
              case 'new':
                return <NewDivider />;
              case 'ask':
                return <AskCard queued={queued} onPress={openAsk} />;
              case 'above':
                return <AboveYouCarousel rows={above} />;
              case 'recap':
                return recap ? (
                  <RecapCard
                    recap={recap}
                    onPress={() =>
                      router.push({
                        pathname: '/group/[id]/recap/[recapId]',
                        params: { id: groupId, recapId: recap.id },
                      })
                    }
                  />
                ) : null;
              case 'pool':
                return pool ? (
                  <View style={{ gap: 2 }}>
                    <PoolBanner
                      peekers={pool.peekers}
                      cents={formatMoney(pool.pool_cents)}
                      onPress={openPool}
                    />
                    {Object.keys(pool.answers).length ? (
                      <Txt size={12} color={tc('#8E968F', 'fg')} center>
                        Only you see earnings on your own messages.
                      </Txt>
                    ) : null}
                  </View>
                ) : null;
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
                    highlighted={flash === item.message.id}
                    pool={pool?.answers[item.message.id]}
                    onPressReplies={(m) => openThread(m.id)}
                    onPressThread={(m) => m.parent_id && openThread(m.parent_id)}
                    onPressQuote={jumpToQuote}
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
              backgroundColor: tc(htg.idle, 'bg'),
              paddingHorizontal: 14,
              height: 34,
              borderRadius: 17,
            }}
          >
            <Txt size={13.5} weight={700} color={tc('#FFFFFF', 'fg')}>
              {newCount > 0 ? `${newCount} new` : 'Latest'}
            </Txt>
            <Ionicons name="arrow-down" size={14} color={tc('#FFFFFF', 'fg')} />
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
          onCreatePoll={answering ? undefined : () => setPolling(true)}
          footer={
            answering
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
            borderTopColor: tc('rgba(232,236,231,0.11)', 'line'),
          }}
        >
          <Txt size={14} color={tc('#8E968F', 'fg')} center>
            {s.is_member
              ? 'Your plan has lapsed. Renew to answer and chat.'
              : 'You\u2019re not a member of this group.'}
          </Txt>
        </View>
      )}

      {actions.sheets}
      <PollComposer visible={polling} onClose={() => setPolling(false)} onSubmit={submitPoll} />
      {sheetOpen ? (
        <BlurView
          intensity={40}
          tint="dark"
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: tc('rgba(0,0,0,0.55)', 'bg'),
          }}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

/** [Entry] Peek Pool banner under today's question. */
function PoolBanner({
  peekers,
  cents,
  onPress,
}: {
  peekers: number;
  cents: string;
  onPress: () => void;
}) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginHorizontal: 14,
        marginVertical: 6,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: tc('rgba(123,0,255,0.2)', 'bg'),
        borderWidth: 1,
        borderColor: tc(htg.pool, 'line'),
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Glyph source={glyphs.eye} size={16} color={tc('#FFFFFF', 'fg')} />
      <Txt size={13} lh={1.35} color={tc('#E8ECE7', 'fg')} style={{ flexShrink: 1 }}>
        <Txt size={13} weight={700} color={tc('#FFFFFF', 'fg')}>
          {peekers} {peekers === 1 ? 'founder' : 'founders'} peeked
        </Txt>{' '}
        into your group this month. Your group&rsquo;s pool is{' '}
        <Txt size={13} weight={700} color={tc(htg.verified, 'fg')}>
          {cents}
        </Txt>
        .
      </Txt>
    </Pressable>
  );
}

/** [R5] Dashed card under today's question: the queue for tomorrow. */
function AskCard({ queued, onPress }: { queued: number; onPress: () => void }) {
  useTheme();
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
        backgroundColor: tc('#171A18', 'bg'),
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: tc('rgba(255,255,0,0.5)', 'line'),
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Ionicons name="bulb-outline" size={18} color={tc('#FFFFFF', 'fg')} />
      <Txt size={13.5} weight={600} color={tc('#FFFFFF', 'fg')} style={{ flex: 1 }}>
        Ask the group tomorrow
      </Txt>
      <Txt size={12} weight={600} color={tc(htg.yours, 'fg')}>
        {queued ? `${queued} in queue ›` : 'Ask ›'}
      </Txt>
    </Pressable>
  );
}
