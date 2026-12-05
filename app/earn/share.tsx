import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { MUTED } from '@/features/bounties/parts';
import {
  exactMoney,
  monthName,
  unitMoney,
  usePeekPool,
  usePoolAnswers,
  type PoolAnswer,
} from '@/features/peekPool/api';
import { PoolCard } from '@/features/peekPool/parts';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';

/** [E3] Your share: this month's earnings by answer. */
export default function PoolShareScreen() {
  const { group } = useLocalSearchParams<{ group: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const on = useFlag('peek_pool');
  const pool = usePeekPool(group ?? null, { enabled: on });
  const answers = usePoolAnswers(on ? (group ?? null) : null);
  const p = pool.data;
  const a = answers.data;
  const unit = p?.me.unit_cents ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: '#0E100F' }}>
      <View
        style={{
          backgroundColor: htg.pool,
          paddingTop: insets.top + 4,
          paddingHorizontal: 18,
          paddingBottom: 18,
          gap: 8,
        }}
      >
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back" style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
          <Ionicons name="chevron-back" size={26} color="#FFFFFF" />
        </Pressable>
        <Txt font="mono" size={28} weight={500} tracking={-1.4} lh={1.05} color="#FFFFFF">
          You earned {exactMoney(p?.me.amount_cents)}
        </Txt>
        {p ? (
          <Txt size={13.5} weight={500} lh={1.4} color={htg.poolSoft}>
            {monthName(p.month)} · {p.me.eligible_units} of {p.eligible_units} units ·{' '}
            {p.me.share_pct}% of the pool
          </Txt>
        ) : null}
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 14, gap: 9, paddingBottom: insets.bottom + 30 }}
        refreshControl={
          <RefreshControl
            refreshing={answers.isRefetching}
            onRefresh={() => {
              void answers.refetch();
              void pool.refetch();
            }}
            tintColor={MUTED}
          />
        }
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Txt font="mono" size={10.5} weight={600} tracking={1} color={MUTED}>
            YOUR ANSWERS · BY EARNINGS
          </Txt>
          {unit > 0 ? (
            <Txt size={11.5} color={MUTED}>
              1 unit = {unitMoney(unit)}
            </Txt>
          ) : null}
        </View>
        {!a ? (
          <ActivityIndicator color={MUTED} style={{ marginTop: 30 }} />
        ) : a.answers.length ? (
          a.answers.map((x) => <AnswerCard key={x.message_id} answer={x} />)
        ) : (
          <Txt size={14} color={MUTED} lh={1.45}>
            No peeks on your answers yet this month. Older answers keep earning when founders read
            past days.
          </Txt>
        )}
        <Txt size={11.5} lh={1.45} color={MUTED} style={{ marginTop: 6 }}>
          Live estimate until the month closes on the 1st. Units only count while you&rsquo;re
          eligible; peeks on members who aren&rsquo;t are split across eligible Pro and Ultimate
          members.
        </Txt>
      </ScrollView>
    </View>
  );
}

function AnswerCard({ answer: x }: { answer: PoolAnswer }) {
  const peeks = x.reads - x.eavesdrops;
  return (
    <PoolCard style={{ gap: 8, paddingVertical: 12 }}>
      <Txt font="mono" size={13.5} weight={500} lh={1.3} tracking={-0.3} color={htg.yours}>
        {x.question}
      </Txt>
      <Txt size={13.5} lh={1.4} color="#C9CEC8" numberOfLines={3}>
        &ldquo;{x.body}&rdquo;
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Glyph source={glyphs.eye} size={13} color="#C9CEC8" />
            <Txt size={12} weight={600} color="#C9CEC8">
              {peeks}
            </Txt>
          </View>
          {x.eavesdrops ? (
            <Txt size={12} weight={600} color={htg.eavesdrop}>
              {x.eavesdrops} {x.eavesdrops === 1 ? 'eavesdrop' : 'eavesdrops'} ×2
            </Txt>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt font="mono" size={17} weight={600} color={x.amount_cents > 0 ? htg.verified : MUTED}>
            {exactMoney(x.amount_cents > 0 ? x.amount_cents : x.could_cents)}
          </Txt>
          <Txt size={10.5} color={MUTED}>
            {x.amount_cents > 0 ? `${x.eligible_units} units` : `could have earnt · ${x.units} units`}
          </Txt>
        </View>
      </View>
    </PoolCard>
  );
}
