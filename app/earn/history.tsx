import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { MUTED } from '@/features/bounties/parts';
import { ago, usePoolHistory, type PoolHistoryItem } from '@/features/peekPool/api';
import { BandTiles, Pill, PoolCard, PoolChart } from '@/features/peekPool/parts';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type Range = '14' | '30' | 'mine';

/** [E4] Peek history: by band and time, never who. */
export default function PeekHistoryScreen() {
  useTheme();
  const { group } = useLocalSearchParams<{ group: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const on = useFlag('peek_pool');
  const [range, setRange] = useState<Range>('14');
  const history = usePoolHistory(
    on ? (group ?? null) : null,
    range === '30' ? 30 : 14,
    range === 'mine',
  );
  const h = history.data;

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 4,
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + 30,
          gap: 12,
        }}
        refreshControl={
          <RefreshControl
            refreshing={history.isRefetching}
            onRefresh={() => void history.refetch()}
            tintColor={tc(MUTED, 'fg')}
          />
        }
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={tc('#FFFFFF', 'fg')} />
        </Pressable>
        <Txt font="mono" size={28} weight={500} tracking={-1.4}>
          Peek history
        </Txt>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(
            [
              ['14', '14 days'],
              ['30', '30 days'],
              ['mine', 'My answers'],
            ] as const
          ).map(([key, label]) => (
            <Pill
              key={key}
              label={label}
              active={range === key}
              height={30}
              onPress={() => setRange(key)}
            />
          ))}
        </View>
        {!h ? (
          <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />
        ) : (
          <>
            <PoolCard>
              <PoolChart days={h.chart} height={80} />
            </PoolCard>
            <BandTiles bands={h.bands} />
            <View>
              {h.items.length ? (
                h.items.map((item, i) => <HistoryRow key={`${item.at}:${i}`} item={item} />)
              ) : (
                <Txt size={13.5} color={tc(MUTED, 'fg')} lh={1.4} style={{ paddingTop: 8 }}>
                  {range === 'mine'
                    ? 'No peeks on your answers in this window yet.'
                    : 'No peeks in this window yet.'}
                </Txt>
              )}
            </View>
            <Txt size={11.5} color={tc(MUTED, 'fg')} lh={1.45}>
              Peekers stay anonymous. You see their band, never who.
            </Txt>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function HistoryRow({ item }: { item: PoolHistoryItem }) {
  useTheme();
  const newEavesdropper = item.kind === 'eavesdrop';
  const band = item.band_label ?? 'A';
  const title = newEavesdropper
    ? 'New eavesdropper \u00B7 counts 2\u00D7'
    : item.eavesdrop
      ? `A ${band} eavesdropper read`
      : `A ${band} founder peeked`;
  const sub = newEavesdropper
    ? `${band} \u00B7 now follows your group`
    : `${item.mine ? 'Your answer' : 'Your group'}${item.question ? ` \u00B7 ${item.question}` : ''}`;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 11,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: tc('rgba(232,236,231,0.07)', 'line'),
      }}
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor:
            newEavesdropper || item.eavesdrop ? tc(htg.eavesdrop, 'bg') : tc('#232825', 'bg'),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Glyph source={glyphs.eye} size={16} color={tc('#FFFFFF', 'fg')} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt size={13.5} weight={600}>
          {title}
        </Txt>
        <Txt size={12} color={tc(MUTED, 'fg')} numberOfLines={1}>
          {sub}
        </Txt>
      </View>
      <Txt size={11.5} color={tc(MUTED, 'fg')}>
        {ago(item.at)}
      </Txt>
    </View>
  );
}
