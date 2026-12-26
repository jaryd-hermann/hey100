import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  groupKey,
  peekError,
  startPeek,
  useBlockedIds,
  useDayMessages,
  useGroupDays,
  useReportedIds,
  type ChatMessage,
  type GroupDay,
  type GroupState,
  type PeekInfo,
} from '@/features/chat/api';
import { DayDivider } from '@/features/chat/DayDivider';
import { LockedRoom } from '@/features/chat/LockedRoom';
import { MessageRow } from '@/features/chat/MessageRow';
import { useMessageActions } from '@/features/chat/useMessageActions';
import { formatXp } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

import { EavesdropSheet } from './EavesdropSheet';
import { EAVESDROPS_KEY, updateEavesdrop, useEavesdrops } from './useEavesdrops';
import { LADDER_KEY } from './useLadder';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type Item =
  | { kind: 'day'; key: string; day: GroupDay }
  | { kind: 'message'; key: string; message: ChatMessage };

const PLAN = { none: 'No plan', member: 'Member', pro: 'Pro', ultimate: 'Ultimate' } as const;

/** [P1] A group above you before peeking, [P2] read-only once you have. */
export function PeekScreen({ state: s }: { state: GroupState }) {
  useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { userId } = useAuth();
  const peek = s.peek!;
  const readable = s.can_read_today;

  const days = useGroupDays(s.group_id, readable);
  const allDays = useMemo(() => (days.data?.pages ?? []).flat(), [days.data]);
  const readableIds = useMemo(() => allDays.filter((d) => d.readable).map((d) => d.id), [allDays]);
  const messages = useDayMessages(s.group_id, readableIds);
  const blocked = useBlockedIds();
  const reported = useReportedIds();
  const actions = useMessageActions({
    groupId: s.group_id,
    myId: userId,
    canReact: false,
    readOnly: true,
  });
  const [roomHeight, setRoomHeight] = useState(0);
  const [busy, setBusy] = useState(false);
  const [eavesdropOpen, setEavesdropOpen] = useState(false);
  const eavesdropping = peek.state === 'eavesdropping';
  const eavesdrops = useEavesdrops();
  const mine = eavesdrops.data?.find((e) => e.group_id === s.group_id);
  const toggle = async (patch: { alerts?: boolean; inTldr?: boolean }) => {
    try {
      await updateEavesdrop(s.group_id, patch);
      await queryClient.invalidateQueries({ queryKey: EAVESDROPS_KEY });
    } catch {
      toast('Couldn\u2019t update that. Try again.');
    }
  };

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: groupKey(s.group_id) }),
      queryClient.invalidateQueries({ queryKey: LADDER_KEY }),
      queryClient.invalidateQueries({ queryKey: EAVESDROPS_KEY }),
    ]);

  const onPeek = async () => {
    setBusy(true);
    try {
      await startPeek(s.group_id);
      await refresh();
    } catch (e) {
      toast(peekError(e instanceof Error ? e.message : null));
    } finally {
      setBusy(false);
    }
  };

  // Ultimate reads every group above for free; still count the visit so the group's peek count is honest.
  const recorded = useRef(false);
  useEffect(() => {
    if (recorded.current || !readable || peek.plan !== 'ultimate' || peek.state !== 'peekable')
      return;
    recorded.current = true;
    startPeek(s.group_id)
      .then(refresh)
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek.plan, peek.state, readable, s.group_id]);

  const items = useMemo<Item[]>(() => {
    const byDay = new Map<string, ChatMessage[]>();
    for (const m of messages.data ?? []) {
      if (m.author_id && blocked.has(m.author_id)) continue;
      if (reported.has(m.id)) continue;
      const list = byDay.get(m.day_question_id ?? '') ?? [];
      list.push(m);
      byDay.set(m.day_question_id ?? '', list);
    }
    const out: Item[] = [];
    for (const day of [...allDays].reverse()) {
      if (!day.readable) continue;
      // Today's question is the card above the room.
      if (day.date !== s.today?.date) out.push({ kind: 'day', key: `d:${day.id}`, day });
      for (const m of byDay.get(day.id) ?? []) out.push({ kind: 'message', key: m.id, message: m });
    }
    return out.reverse();
  }, [allDays, blocked, messages.data, reported, s.today?.date]);

  const openInfo = () => router.push({ pathname: '/group/[id]/info', params: { id: s.group_id } });

  return (
    <View style={{ flex: 1, backgroundColor: tc('#000000', 'bg') }}>
      <StatusBar style="light" />
      <View style={{ paddingTop: insets.top + 4, paddingHorizontal: 12, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityLabel="Back"
            style={{ padding: 4 }}
          >
            <Ionicons name="chevron-back" size={26} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
          <Pressable
            style={{ flex: 1, gap: 1 }}
            onPress={openInfo}
            accessibilityRole="button"
            accessibilityLabel="Group info"
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {readable ? null : (
                <Glyph source={glyphs.lockSolid} size={13} color={tc('#FFFFFF', 'fg')} />
              )}
              <Txt
                font="mono"
                size={15}
                weight={700}
                color={tc('#FFFFFF', 'fg')}
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {s.label}
              </Txt>
            </View>
            <Txt size={12} color={tc('rgba(255,255,255,0.85)', 'fg')} numberOfLines={1}>
              {s.member_count} founders · {formatXp(s.combined_mrr_cents)} XP
            </Txt>
          </Pressable>
          {readable ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                height: 30,
                paddingHorizontal: 11,
                borderRadius: 15,
                backgroundColor: eavesdropping ? tc(htg.eavesdrop, 'bg') : tc('#FFFFFF', 'bg'),
              }}
            >
              <Glyph
                source={glyphs.eye}
                size={14}
                color={eavesdropping ? '#FFFFFF' : tc('#111111', 'fg')}
              />
              <Txt
                font="mono"
                size={11}
                weight={700}
                color={eavesdropping ? '#FFFFFF' : tc('#111111', 'fg')}
              >
                {eavesdropping ? 'EAVESDROPPING' : 'PEEKING'}
              </Txt>
            </View>
          ) : null}
          <Pressable
            onPress={openInfo}
            accessibilityLabel="Group info"
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              backgroundColor: tc('#1F2321', 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
        </View>

        {s.today ? (
          <View
            style={{ padding: 14, borderRadius: 18, backgroundColor: tc('#171A18', 'bg'), gap: 7 }}
          >
            <Txt font="mono" size={10} weight={700} color={tc('#8E968F', 'fg')} tracking={1.2}>
              THEIR QUESTION TODAY
            </Txt>
            <Txt
              font="mono"
              size={17}
              weight={500}
              color={tc('#FFFFFF', 'fg')}
              lh={1.25}
              tracking={-0.5}
            >
              {s.today.text}
            </Txt>
          </View>
        ) : null}
        {eavesdropping && mine ? (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <PinkSwitch
                label="Alert me when they answer"
                on={mine.alerts}
                onPress={() => void toggle({ alerts: !mine.alerts })}
              />
              <PinkSwitch
                label="Add to my Summary"
                on={mine.in_tldr}
                onPress={() => void toggle({ inTldr: !mine.in_tldr })}
              />
            </View>
            <Txt font="mono" size={10.5} color={tc('#8E968F', 'fg')} tracking={0.6}>
              FULL HISTORY · SINCE {sinceLabel(mine.since)}
            </Txt>
          </View>
        ) : null}
      </View>

      <View
        style={{
          flex: 1,
          marginTop: 12,
          backgroundColor: tc('#0B0C0B', 'bg'),
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          overflow: 'hidden',
        }}
        onLayout={(e) => setRoomHeight(e.nativeEvent.layout.height)}
      >
        {readable ? (
          <FlatList
            inverted
            data={items}
            keyExtractor={(i) => i.key}
            contentContainerStyle={{ paddingVertical: 10 }}
            onEndReached={() =>
              days.hasNextPage && !days.isFetchingNextPage && void days.fetchNextPage()
            }
            onEndReachedThreshold={0.6}
            ListEmptyComponent={
              messages.isLoading || days.isLoading ? (
                <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ margin: 24 }} />
              ) : (
                <Txt muted center style={{ margin: 24, transform: [{ scaleY: -1 }] }}>
                  No answers yet today.
                </Txt>
              )
            }
            renderItem={({ item }) =>
              item.kind === 'day' ? (
                <DayDivider day={item.day} today={s.today?.date} />
              ) : (
                <MessageRow
                  message={item.message}
                  mine={false}
                  myId={userId}
                  onLongPress={actions.openMenu}
                  onReact={actions.onReact}
                  onPressAuthor={(uid) => router.push({ pathname: '/u/[id]', params: { id: uid } })}
                  onPressReplies={(m) =>
                    router.push({
                      pathname: '/group/[id]/thread/[messageId]',
                      params: { id: s.group_id, messageId: m.id },
                    })
                  }
                  onPressThread={(m) =>
                    m.parent_id &&
                    router.push({
                      pathname: '/group/[id]/thread/[messageId]',
                      params: { id: s.group_id, messageId: m.parent_id },
                    })
                  }
                />
              )
            }
          />
        ) : (
          <>
            <LockedRoom
              height={roomHeight}
              chipTop={110}
              label={`${s.answers_today} ${s.answers_today === 1 ? 'answer' : 'answers'} today`}
            />
            <PeekCta peek={peek} busy={busy} onPeek={onPeek} />
          </>
        )}
      </View>

      {readable ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: insets.bottom + 6,
            backgroundColor: tc('#0B0C0B', 'bg'),
            borderTopWidth: 1,
            borderTopColor: tc('rgba(232,236,231,0.1)', 'line'),
          }}
        >
          <Glyph source={glyphs.eye} size={14} color={tc('#A9B0A9', 'fg')} />
          <Txt
            size={13}
            weight={500}
            color={tc('#A9B0A9', 'fg')}
            style={{ flex: 1 }}
            numberOfLines={1}
          >
            Read-only
            {eavesdropping
              ? ' · Ultimate'
              : s.today
                ? ` · ${s.today.peeks} ${s.today.peeks === 1 ? 'peek' : 'peeks'}`
                : ''}
          </Txt>
          <Pressable
            onPress={() => setEavesdropOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              height: 46,
              paddingHorizontal: 20,
              borderRadius: 23,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: eavesdropping ? 'transparent' : tc(htg.eavesdrop, 'bg'),
              borderWidth: eavesdropping ? 1.5 : 0,
              borderColor: tc(htg.eavesdrop, 'line'),
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Txt
              size={15}
              weight={700}
              color={eavesdropping ? tc(htg.eavesdrop, 'fg') : '#FFFFFF'}
            >
              {eavesdropping ? 'Eavesdropping \u2713' : 'Eavesdrop on them'}
            </Txt>
          </Pressable>
        </View>
      ) : null}
      <EavesdropSheet
        state={s}
        visible={eavesdropOpen}
        onClose={() => setEavesdropOpen(false)}
        onChanged={refresh}
      />
      {actions.sheets}
    </View>
  );
}

function sinceLabel(iso: string): string {
  return new Date(iso)
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    .toUpperCase();
}

/** [R11] Pink toggle pill: alerts and "Add to my Summary". */
function PinkSwitch({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        minHeight: 38,
        paddingHorizontal: 11,
        borderRadius: 14,
        borderWidth: 1.5,
        borderColor: tc(htg.eavesdrop, 'line'),
        backgroundColor: on ? tc(htg.eavesdrop, 'bg') : 'transparent',
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Ionicons
        name={on ? 'checkmark-circle' : 'ellipse-outline'}
        size={16}
        color={tc('#FFFFFF', 'fg')}
      />
      <Txt
        size={12.5}
        weight={700}
        color={tc('#FFFFFF', 'fg')}
        style={{ flex: 1 }}
        numberOfLines={2}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

/** The big white button and what's stopping you, per plan §5. */
function PeekCta({ peek, busy, onPeek }: { peek: PeekInfo; busy: boolean; onPeek: () => void }) {
  useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const paywall = (plan: 'pro' | 'ultimate') =>
    router.push({ pathname: '/paywall', params: { upgrade: '1', plan } });

  const weeklyLeft = peek.peeks_left - peek.credits;
  const allowance =
    peek.plan === 'ultimate'
      ? 'Ultimate · unlimited peeks · read-only'
      : peek.plan === 'pro' && peek.weekly_limit
        ? `Pro · ${weeklyLeft} of ${peek.weekly_limit} peeks left this week${peek.credits ? ` · ${peek.credits} credits` : ''} · read-only`
        : `${PLAN[peek.plan]} · ${peek.credits} peek ${peek.credits === 1 ? 'credit' : 'credits'} · read-only`;

  const cta: { label: string; sub: string; onPress: () => void; lock?: boolean } = (() => {
    switch (peek.state) {
      case 'needs_answer':
        return {
          label: 'Answer your question first',
          sub: 'Peeking opens once you\u2019ve answered today in your own group.',
          onPress: () => router.dismissTo('/(tabs)/chats'),
        };
      case 'needs_plan':
        return {
          label: 'Get peeks',
          sub: 'Your plan doesn\u2019t include peeks.',
          onPress: () => paywall('pro'),
        };
      case 'out_of_peeks':
        return {
          label: 'Get more peeks',
          sub: 'You\u2019ve used this week\u2019s peeks. They reset Monday.',
          onPress: () => paywall('ultimate'),
        };
      case 'beyond_plan':
        return {
          label: 'Unlock with Ultimate',
          sub: 'Pro peeks reach two bands up. Ultimate opens every group above.',
          onPress: () => paywall('ultimate'),
        };
      default:
        return { label: 'Peek on this group', sub: allowance, onPress: onPeek, lock: true };
    }
  })();

  return (
    <View style={{ position: 'absolute', left: 14, right: 14, bottom: insets.bottom + 12, gap: 8 }}>
      <Pressable
        onPress={cta.onPress}
        disabled={busy}
        accessibilityRole="button"
        style={({ pressed }) => ({
          height: 56,
          borderRadius: 28,
          backgroundColor: tc('#FFFFFF', 'bg'),
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          opacity: pressed || busy ? 0.8 : 1,
        })}
      >
        {busy ? (
          <ActivityIndicator color={tc('#111111', 'fg')} />
        ) : (
          <>
            {cta.lock ? (
              <Glyph source={glyphs.lockSolid} size={14} color={tc('#111111', 'fg')} />
            ) : null}
            <Txt size={16} weight={700} color={tc('#111111', 'fg')}>
              {cta.label}
            </Txt>
          </>
        )}
      </Pressable>
      <Txt size={12.5} color={tc('#8E968F', 'fg')} center>
        {cta.sub}
      </Txt>
      {peek.plan !== 'ultimate' ? (
        <Txt
          size={13.5}
          weight={700}
          color={tc(htg.verified, 'fg')}
          center
          onPress={() => paywall('ultimate')}
          suppressHighlighting
          style={{ textDecorationLine: 'underline' }}
        >
          Get unlimited peeks ›
        </Txt>
      ) : null}
    </View>
  );
}
