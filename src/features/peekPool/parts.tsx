import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { CARD, CARD_LINE, MUTED } from '@/features/bounties/parts';
import { htg } from '@/theme/tokens';

import { dayMonth, type PoolBand, type PoolDay } from './api';

const PEEK_BAR = '#4A504B';

export function PoolCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[
        {
          padding: 14,
          borderRadius: 18,
          backgroundColor: CARD,
          borderWidth: 1,
          borderColor: CARD_LINE,
          gap: 10,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** White card with the ink outline and drop shadow. */
export function InkCard({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return (
    <View
      style={[
        {
          padding: 14,
          borderRadius: 18,
          backgroundColor: '#FFFFFF',
          borderWidth: 2,
          borderColor: '#111111',
          shadowColor: '#000000',
          shadowOpacity: 1,
          shadowRadius: 0,
          shadowOffset: { width: 0, height: 4 },
          gap: 9,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Stacked daily bars: peeks grey, eavesdrops pink, today highlighted. */
export function PoolChart({ days, height = 90 }: { days: PoolDay[]; height?: number }) {
  const max = Math.max(1, ...days.map((d) => d.peeks + d.eavesdrops * 2));
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height }}>
        {days.map((d, i) => {
          const last = i === days.length - 1;
          const peekH = Math.round((d.peeks / max) * (height - 4));
          const evH = Math.round(((d.eavesdrops * 2) / max) * (height - 4));
          return (
            <View
              key={d.date}
              style={{ flex: 1, height: '100%', justifyContent: 'flex-end', gap: 2 }}
              accessibilityLabel={`${dayMonth(d.date)}: ${d.peeks} peeks, ${d.eavesdrops} eavesdrops`}
            >
              {evH > 0 ? (
                <View style={{ height: evH, borderRadius: 3, backgroundColor: htg.eavesdrop }} />
              ) : null}
              <View
                style={{
                  height: Math.max(peekH, 3),
                  borderRadius: 3,
                  backgroundColor: last ? '#E8ECE7' : PEEK_BAR,
                  opacity: peekH > 0 ? 1 : 0.4,
                }}
              />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt size={10.5} color={MUTED}>
          {days.length ? dayMonth(days[0].date) : ''}
        </Txt>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Legend color={PEEK_BAR} label="Peeks" />
          <Legend color={htg.eavesdrop} label={'Eavesdrops \u00D72'} />
        </View>
        <Txt size={10.5} color={MUTED}>
          Today
        </Txt>
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Txt size={10.5} color={MUTED}>
        {label}
      </Txt>
    </View>
  );
}

/** Top three bands peekers came from this month. */
export function BandTiles({ bands }: { bands: PoolBand[] }) {
  if (!bands.length) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {bands.slice(0, 3).map((b) => (
        <View
          key={b.band_id}
          style={{
            flex: 1,
            paddingVertical: 9,
            paddingHorizontal: 10,
            borderRadius: 12,
            backgroundColor: CARD,
          }}
        >
          <Txt font="mono" size={15} weight={600}>
            {b.pct}%
          </Txt>
          <Txt size={11} color={MUTED}>
            from {b.label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

export function Pill({
  label,
  active,
  color = '#E8ECE7',
  ink = '#111111',
  onPress,
  chevron,
  height = 34,
}: {
  label: string;
  active?: boolean;
  color?: string;
  ink?: string;
  onPress?: () => void;
  chevron?: boolean;
  height?: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={({ pressed }) => ({
        height,
        paddingHorizontal: chevron ? 12 : 14,
        borderRadius: height / 2,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: active ? color : CARD,
        borderWidth: chevron ? 1 : 0,
        borderColor: 'rgba(232,236,231,0.16)',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Txt size={13.5} weight={700} color={active ? ink : '#C9CEC8'} numberOfLines={1}>
        {label}
      </Txt>
      {chevron ? <Ionicons name="chevron-down" size={14} color="#C9CEC8" /> : null}
    </Pressable>
  );
}

const STEPS = [
  ['Founders peek in', 'Paid members from groups below read your chat.'],
  ['Up to 50% comes back', 'Part of that peek revenue goes into your group\u2019s pool.'],
  ['Split by your answers', 'Every peek on your answer is a unit. Eavesdroppers count 2\u00D7.'],
  [
    'Become eligible',
    'Be on Pro or Ultimate, answer 10 questions in your group, and renew once.',
  ],
] as const;

/** [E2b] First tap on Peek Pool: how it works. */
export function PoolExplainer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: htg.pool }}>
        <ScrollView
          contentContainerStyle={{
            paddingTop: insets.top + 14,
            paddingHorizontal: 22,
            paddingBottom: insets.bottom + 24,
            gap: 18,
            flexGrow: 1,
          }}
        >
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close" style={{ alignSelf: 'flex-start' }}>
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
          <Txt font="mono" size={32} weight={500} tracking={-1.6} lh={1.1} color="#FFFFFF">
            Your answers earn.
          </Txt>
          {STEPS.map(([title, body], i) => (
            <InkCard key={title} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', shadowOffset: { width: 0, height: 3 } }}>
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: '#111111',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Txt font="mono" size={13} weight={700} color="#FFFFFF">
                  {i + 1}
                </Txt>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt size={15} weight={700} color="#111111">
                  {title}
                </Txt>
                <Txt size={13} lh={1.38} color="#3A2E4A">
                  {body}
                </Txt>
              </View>
            </InkCard>
          ))}
          <Txt size={12} lh={1.45} color={htg.poolSoft}>
            Peekers stay anonymous. You see their band, never who.
          </Txt>
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={({ pressed }) => ({
              height: 54,
              borderRadius: 27,
              backgroundColor: '#FFFFFF',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Txt size={16} weight={700} color="#111111">
              See our pool
            </Txt>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Purple pool chip for the group header. */
export function PoolChip({ cents, onPress }: { cents: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Peek Pool ${cents}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 32,
        paddingHorizontal: 10,
        borderRadius: 16,
        backgroundColor: htg.pool,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Glyph source={glyphs.coin} size={16} color="#FFFFFF" />
      <Txt font="mono" size={12.5} weight={700} color="#FFFFFF">
        {cents}
      </Txt>
    </Pressable>
  );
}
