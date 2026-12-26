import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { useGroupSearch, useGroupState, type SearchHit } from '@/features/chat/api';
import { dayLabel } from '@/features/chat/DayDivider';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** Search one group: its questions, and messages on days you can read. */
export default function GroupSearchScreen() {
  useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const state = useGroupState(groupId);
  const [query, setQuery] = useState('');
  const results = useGroupSearch(groupId, query);
  const today = state.data?.today?.date;
  const ready = query.trim().length >= 2;

  const openDay = (date: string) =>
    router.push({ pathname: '/group/[id]/day/[date]', params: { id: groupId, date } });
  const openHit = (hit: SearchHit) => {
    if (hit.kind === 'answer') {
      router.push({
        pathname: '/group/[id]/thread/[messageId]',
        params: { id: groupId, messageId: hit.id },
      });
    } else if (hit.kind === 'thread_reply' && hit.parent_id) {
      router.push({
        pathname: '/group/[id]/thread/[messageId]',
        params: { id: groupId, messageId: hit.parent_id },
      });
    } else {
      openDay(hit.date);
    }
  };

  const questions = results.data?.questions ?? [];
  const messages = results.data?.messages ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <View
        style={{
          paddingTop: insets.top + 6,
          paddingBottom: 10,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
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
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            height: 40,
            borderRadius: 20,
            paddingHorizontal: 14,
            backgroundColor: tc('#171A18', 'bg'),
          }}
        >
          <Glyph source={glyphs.search} size={16} color={tc('#8E968F', 'fg')} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder={`Search ${state.data?.label ?? 'this group'}`}
            placeholderTextColor={tc('#5E655F', 'fg')}
            returnKeyType="search"
            style={{ flex: 1, color: tc('#FFFFFF', 'fg'), fontSize: 15 }}
          />
          {results.isFetching ? (
            <ActivityIndicator size="small" color={tc('#8E968F', 'fg')} />
          ) : null}
        </View>
      </View>

      <ScrollView
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {!ready ? (
          <Txt muted center style={{ marginTop: 40, paddingHorizontal: 32 }}>
            Search questions and answers in this group. Days you haven&rsquo;t unlocked stay hidden.
          </Txt>
        ) : results.data && !questions.length && !messages.length ? (
          <Txt muted center style={{ marginTop: 40 }}>
            Nothing matches &ldquo;{query.trim()}&rdquo;.
          </Txt>
        ) : null}

        {ready && questions.length ? <Section title="QUESTIONS" /> : null}
        {ready
          ? questions.map((q) => (
              <Pressable
                key={q.id}
                onPress={() => openDay(q.date)}
                style={({ pressed }) => ({
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  gap: 4,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Txt
                  font="mono"
                  size={10.5}
                  weight={700}
                  color={q.date === today ? tc(htg.yours, 'fg') : tc('#8E968F', 'fg')}
                  tracking={1}
                >
                  {dayLabel(q.date, today)}
                </Txt>
                <Txt font="mono" size={14.5} color={tc('#FFFFFF', 'fg')} lh={1.3} numberOfLines={3}>
                  {q.text}
                </Txt>
              </Pressable>
            ))
          : null}

        {ready && messages.length ? <Section title="MESSAGES" /> : null}
        {ready
          ? messages.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => openHit(m)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: 10,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Avatar
                  name={m.author?.name}
                  path={m.author?.avatar_path}
                  seed={m.author?.id}
                  size={30}
                />
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    <Txt
                      size={13}
                      weight={600}
                      color={tc('#E8ECE7', 'fg')}
                      numberOfLines={1}
                      style={{ flexShrink: 1 }}
                    >
                      {m.author?.name || 'Founder'}
                    </Txt>
                    <Txt font="mono" size={10.5} color={tc('#8E968F', 'fg')}>
                      {m.kind === 'answer'
                        ? 'ANSWER'
                        : m.kind === 'thread_reply'
                          ? 'REPLY'
                          : 'CHAT'}{' '}
                      · {dayLabel(m.date, today)}
                    </Txt>
                  </View>
                  <Txt size={14} color={tc('#FFFFFF', 'fg')} lh={1.35} numberOfLines={3}>
                    {m.body}
                  </Txt>
                  <Txt size={12} color={tc('#8E968F', 'fg')} numberOfLines={1}>
                    {m.question}
                  </Txt>
                </View>
              </Pressable>
            ))
          : null}
      </ScrollView>
    </View>
  );
}

function Section({ title }: { title: string }) {
  useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 4,
      }}
    >
      <Txt font="mono" size={10.5} weight={700} color={tc('#8E968F', 'fg')} tracking={1}>
        {title}
      </Txt>
      <View style={{ flex: 1, height: 1, backgroundColor: tc('rgba(232,236,231,0.11)', 'bg') }} />
    </View>
  );
}
