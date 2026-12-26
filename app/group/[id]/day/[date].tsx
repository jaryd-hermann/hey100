import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  groupKey,
  peekError,
  startPeek,
  useBlockedIds,
  useDayAnswers,
  useGroupDay,
  useGroupRealtime,
  useGroupState,
  useReportedIds,
} from '@/features/chat/api';
import { dayLabel } from '@/features/chat/DayDivider';
import { MessageRow } from '@/features/chat/MessageRow';
import { useMessageActions } from '@/features/chat/useMessageActions';
import { LADDER_KEY } from '@/features/peek/useLadder';
import { formatXp } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** [Q1] One day's question with every answer. Tap an answer to open its thread. */
export default function DayScreen() {
  useTheme();
  const { id, date } = useLocalSearchParams<{ id: string; date: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { userId } = useAuth();
  const state = useGroupState(groupId);
  const s = state.data;
  const dayQuery = useGroupDay(groupId, String(date));
  const day = dayQuery.data;
  const answers = useDayAnswers(groupId, day?.readable ? day.id : undefined);
  const blocked = useBlockedIds();
  const reported = useReportedIds();
  useGroupRealtime(groupId, !!s?.is_member);

  const actions = useMessageActions({
    groupId,
    myId: userId,
    canReact: !!s?.can_post && !!day?.readable,
    readOnly: !s?.is_member,
  });
  const rows = (answers.data ?? []).filter(
    (m) =>
      !reported.has(m.id) && (!m.author_id || m.author_id === userId || !blocked.has(m.author_id)),
  );
  const queryClient = useQueryClient();
  const toast = useToast();
  const [peeking, setPeeking] = useState(false);
  const peek = !s?.is_member ? s?.peek : null;
  const canPeekDay =
    !!peek && !!day && !day.readable && peek.plan !== 'ultimate' && peek.state !== 'not_above';

  const onPeekDay = async () => {
    if (!day) return;
    setPeeking(true);
    try {
      await startPeek(groupId, day.date);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
        queryClient.invalidateQueries({ queryKey: LADDER_KEY }),
      ]);
    } catch (e) {
      toast({ message: peekError(e instanceof Error ? e.message : null) });
    } finally {
      setPeeking(false);
    }
  };

  // Ultimate reads every day above for free; still record past-day reads so older answers keep earning.
  const recorded = useRef<string | null>(null);
  useEffect(() => {
    if (!day?.readable || !peek || peek.plan !== 'ultimate' || day.date === s?.today?.date) return;
    if (recorded.current === day.date) return;
    recorded.current = day.date;
    startPeek(groupId, day.date).catch(() => undefined);
  }, [day?.date, day?.readable, groupId, peek, s?.today?.date]);

  const openThread = (messageId: string) =>
    router.push({ pathname: '/group/[id]/thread/[messageId]', params: { id: groupId, messageId } });

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingBottom: 10,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          borderBottomWidth: 1,
          borderBottomColor: tc('rgba(232,236,231,0.11)', 'line'),
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={tc('#FFFFFF', 'fg')} />
        </Pressable>
        <Txt font="mono" size={16} weight={600} numberOfLines={1} style={{ flex: 1 }}>
          Question · {s?.label ?? ''}
        </Txt>
      </View>

      {dayQuery.isLoading ? (
        <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ marginTop: 40 }} />
      ) : !day ? (
        <Txt muted center style={{ marginTop: 40 }}>
          This question isn&rsquo;t available.
        </Txt>
      ) : (
        <FlatList
          data={day.readable ? rows : []}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ListHeaderComponent={
            <View style={{ padding: 14, gap: 12 }}>
              <View
                style={{
                  backgroundColor: tc(htg.yours, 'bg'),
                  borderRadius: 18,
                  borderWidth: 2,
                  borderColor: tc('#111111', 'line'),
                  padding: 14,
                  gap: 7,
                }}
              >
                <Txt font="mono" size={10.5} weight={700} color={onYours('#3A3A14', 'rgba(255,255,255,0.78)')} tracking={1}>
                  {dayLabel(day.date, s?.today?.date)}
                </Txt>
                <Txt
                  font="mono"
                  size={18}
                  weight={500}
                  color={onYours()}
                  lh={1.28}
                  tracking={-0.4}
                >
                  {day.text}
                </Txt>
                {day.asked_by ? (
                  <Txt size={12} color={onYours('#3A3A14', 'rgba(255,255,255,0.78)')}>
                    Asked by {day.asked_by}
                  </Txt>
                ) : null}
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Stat label="Answers" value={String(day.answers)} />
                <Stat label="Replies" value={String(day.replies)} />
                <Stat label="Peeks" value={String(day.peeks)} eye />
                <Stat label="XP" value={formatXp(day.power_cents)} accent />
              </View>

              {day.readable ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
                  <Txt
                    font="mono"
                    size={10.5}
                    weight={700}
                    color={tc('#8E968F', 'fg')}
                    tracking={1}
                  >
                    {rows.length} {rows.length === 1 ? 'ANSWER' : 'ANSWERS'}
                  </Txt>
                  <View
                    style={{
                      flex: 1,
                      height: 1,
                      backgroundColor: tc('rgba(232,236,231,0.11)', 'bg'),
                    }}
                  />
                </View>
              ) : (
                <View style={{ gap: 12, paddingTop: 8 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      justifyContent: 'center',
                    }}
                  >
                    <Glyph source={glyphs.lockSolid} size={13} color={tc('#8E968F', 'fg')} />
                    <Txt size={14} color={tc('#8E968F', 'fg')}>
                      {s?.is_member
                        ? 'Answer this question to read the answers.'
                        : 'Peek on this question to read its answers.'}
                    </Txt>
                  </View>
                  {canPeekDay && peek ? (
                    <Pressable
                      onPress={() => void onPeekDay()}
                      disabled={peeking || peek.peeks_left <= 0}
                      accessibilityRole="button"
                      style={({ pressed }) => ({
                        height: 50,
                        borderRadius: 25,
                        backgroundColor: tc('#FFFFFF', 'bg'),
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        opacity: peeking || peek.peeks_left <= 0 ? 0.5 : pressed ? 0.85 : 1,
                      })}
                    >
                      {peeking ? (
                        <ActivityIndicator color={tc('#111111', 'fg')} />
                      ) : (
                        <>
                          <Glyph source={glyphs.eye} size={16} color={tc('#111111', 'fg')} />
                          <Txt size={15} weight={700} color={tc('#111111', 'fg')}>
                            {peek.peeks_left > 0
                              ? `Peek this question \u00B7 1 of ${peek.peeks_left} left`
                              : 'No peeks left this week'}
                          </Txt>
                        </>
                      )}
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          }
          ListEmptyComponent={
            day.readable && answers.isLoading ? (
              <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ marginTop: 20 }} />
            ) : null
          }
          renderItem={({ item }) => (
            <MessageRow
              message={item}
              mine={item.author_id === userId}
              myId={userId}
              onPress={(m) => openThread(m.id)}
              onPressReplies={(m) => openThread(m.id)}
              onLongPress={actions.openMenu}
              onReact={actions.onReact}
              onPressAuthor={(uid) => router.push({ pathname: '/u/[id]', params: { id: uid } })}
            />
          )}
        />
      )}
      {actions.sheets}
    </View>
  );
}

function Stat({
  label,
  value,
  eye,
  accent,
}: {
  label: string;
  value: string;
  eye?: boolean;
  accent?: boolean;
}) {
  useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: tc('#171A18', 'bg'),
        borderRadius: 14,
        paddingVertical: 10,
        paddingHorizontal: 10,
        gap: 3,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {eye ? <Glyph source={glyphs.eye} size={12} color={tc('#FFFFFF', 'fg')} /> : null}
        <Txt
          font="mono"
          size={14}
          weight={700}
          color={accent ? tc(htg.yours, 'fg') : tc('#FFFFFF', 'fg')}
          numberOfLines={1}
        >
          {value}
        </Txt>
      </View>
      <Txt size={11} color={tc('#8E968F', 'fg')}>
        {label}
      </Txt>
    </View>
  );
}
