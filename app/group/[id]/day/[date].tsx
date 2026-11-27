import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import {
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
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

/** [Q1] One day's question with every answer. Tap an answer to open its thread. */
export default function DayScreen() {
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
  const openThread = (messageId: string) =>
    router.push({ pathname: '/group/[id]/thread/[messageId]', params: { id: groupId, messageId } });

  return (
    <View style={{ flex: 1, backgroundColor: '#0E100F' }}>
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingBottom: 10,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          borderBottomWidth: 1,
          borderBottomColor: 'rgba(232,236,231,0.11)',
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color="#FFFFFF" />
        </Pressable>
        <Txt font="mono" size={16} weight={600} numberOfLines={1} style={{ flex: 1 }}>
          Question · {s?.label ?? ''}
        </Txt>
      </View>

      {dayQuery.isLoading ? (
        <ActivityIndicator color="#8E968F" style={{ marginTop: 40 }} />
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
                  backgroundColor: day.date === s?.today?.date ? htg.yours : '#000000',
                  borderRadius: 18,
                  borderWidth: day.date === s?.today?.date ? 2 : 1.5,
                  borderColor: day.date === s?.today?.date ? '#111111' : 'rgba(232,236,231,0.18)',
                  padding: 14,
                  gap: 7,
                }}
              >
                <Txt
                  font="mono"
                  size={10.5}
                  weight={700}
                  color={day.date === s?.today?.date ? '#3A3A14' : '#8E968F'}
                  tracking={1}
                >
                  {dayLabel(day.date, s?.today?.date)}
                </Txt>
                <Txt
                  font="mono"
                  size={18}
                  weight={500}
                  color={day.date === s?.today?.date ? '#111111' : '#FFFFFF'}
                  lh={1.28}
                  tracking={-0.4}
                >
                  {day.text}
                </Txt>
                {day.asked_by ? (
                  <Txt size={12} color={day.date === s?.today?.date ? '#3A3A14' : '#8E968F'}>
                    Asked by {day.asked_by}
                  </Txt>
                ) : null}
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Stat label="Answers" value={String(day.answers)} />
                <Stat label="Replies" value={String(day.replies)} />
                <Stat label="Peeks" value={String(day.peeks)} eye />
                <Stat label="Power" value={formatMrr(day.power_cents)} accent />
              </View>

              {day.readable ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
                  <Txt font="mono" size={10.5} weight={700} color="#8E968F" tracking={1}>
                    {rows.length} {rows.length === 1 ? 'ANSWER' : 'ANSWERS'}
                  </Txt>
                  <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(232,236,231,0.11)' }} />
                </View>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingTop: 8,
                    justifyContent: 'center',
                  }}
                >
                  <Glyph source={glyphs.lockSolid} size={13} color="#8E968F" />
                  <Txt size={14} color="#8E968F">
                    {s?.is_member
                      ? 'Answer this question to read the answers.'
                      : 'Peek on this group to read today\u2019s answers.'}
                  </Txt>
                </View>
              )}
            </View>
          }
          ListEmptyComponent={
            day.readable && answers.isLoading ? (
              <ActivityIndicator color="#8E968F" style={{ marginTop: 20 }} />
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
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: '#171A18',
        borderRadius: 14,
        paddingVertical: 10,
        paddingHorizontal: 10,
        gap: 3,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {eye ? <Glyph source={glyphs.eye} size={12} color="#FFFFFF" /> : null}
        <Txt
          font="mono"
          size={14}
          weight={700}
          color={accent ? htg.yours : '#FFFFFF'}
          numberOfLines={1}
        >
          {value}
        </Txt>
      </View>
      <Txt size={11} color="#8E968F">
        {label}
      </Txt>
    </View>
  );
}
