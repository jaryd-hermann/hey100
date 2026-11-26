import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';

import type { Ladder, LadderRow } from './useLadder';

const MUTED = '#8E968F';
const OTHERS_PREVIEW = 2;

/** [R3] "HTG Ladder" card (your category) plus "Other categories" with See all. */
export function LadderSection({ ladder }: { ladder: Ladder }) {
  const [showAll, setShowAll] = useState(false);
  if (!ladder.own.length && !ladder.others.length) return null;
  const others = showAll ? ladder.others : ladder.others.slice(0, OTHERS_PREVIEW);

  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      {ladder.own.length ? (
        <View
          style={{
            gap: 2,
            paddingTop: 10,
            paddingBottom: 4,
            paddingHorizontal: 4,
            borderRadius: 20,
            borderWidth: 1.5,
            borderColor: 'rgba(232,236,231,0.28)',
            backgroundColor: '#121412',
          }}
        >
          <Header title="HTG Ladder" right={ladder.category_label ? `${ladder.category_label} · suggested` : 'suggested'} />
          {ladder.own.map((row) => (
            <LadderItem key={row.group_id ?? row.label} row={row} />
          ))}
        </View>
      ) : null}

      {ladder.others.length ? (
        <View style={{ gap: 2 }}>
          <Header
            title="Other categories"
            right={ladder.others.length > OTHERS_PREVIEW ? (showAll ? 'Show less' : 'See all ›') : null}
            onPress={() => setShowAll((v) => !v)}
          />
          {others.map((row) => (
            <LadderItem key={row.group_id ?? row.label} row={row} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Header({ title, right, onPress }: { title: string; right: string | null; onPress?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 6, paddingVertical: 2 }}>
      <Txt font="mono" size={15} weight={600} tracking={-0.3}>
        {title}
      </Txt>
      {right ? (
        <Txt size={12} color={MUTED} onPress={onPress} suppressHighlighting>
          {right}
        </Txt>
      ) : null}
    </View>
  );
}

function LadderItem({ row }: { row: LadderRow }) {
  const router = useRouter();
  return (
    <Pressable
      disabled={!row.group_id}
      onPress={() => row.group_id && router.push({ pathname: '/group/[id]', params: { id: row.group_id } })}
      accessibilityRole="button"
      accessibilityLabel={`${row.label}, ${STATE_LABEL[row.state]}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 16, opacity: row.state === 'empty' ? 0.55 : pressed ? 0.7 : 1 })}
    >
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: '#000000',
          borderWidth: 1.5,
          borderColor: 'rgba(255,255,255,0.55)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Glyph source={glyphs.lockSolid} size={22} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt size={15} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
            {row.label}
          </Txt>
          {row.state === 'eavesdropping' ? (
            <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: htg.eavesdrop }}>
              <Txt font="mono" size={8.5} weight={700} color="#FFFFFF">
                EAVESDROPPING
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt size={12.5} color={MUTED} numberOfLines={1}>
          {row.state === 'empty' ? 'No founders here yet' : row.question ?? `${row.answers_today} answers today`}
        </Txt>
      </View>
      <StateBadge row={row} />
    </Pressable>
  );
}

const STATE_LABEL: Record<LadderRow['state'], string> = {
  peekable: 'Peek',
  peeked_today: 'Peeked today',
  needs_answer: 'Answer yours first',
  needs_plan: 'Pro',
  out_of_peeks: 'Out of peeks',
  beyond_plan: 'Ultimate',
  eavesdropping: 'Eavesdropping',
  empty: 'No founders yet',
};

function StateBadge({ row }: { row: LadderRow }) {
  switch (row.state) {
    case 'peekable':
    case 'peeked_today':
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#FFFFFF' }}>
          <Glyph source={glyphs.eye} size={14} color="#111111" />
          <Txt size={11.5} weight={700} color="#111111">
            {row.state === 'peeked_today' ? 'Open' : 'Peek'}
          </Txt>
        </View>
      );
    case 'empty':
      return null;
    case 'eavesdropping':
      return <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: htg.eavesdrop }} />;
    case 'beyond_plan':
    case 'needs_plan':
      return (
        <Txt font="mono" size={10.5} weight={600} color={MUTED}>
          {row.state === 'beyond_plan' ? 'ULTIMATE' : 'PRO'}
        </Txt>
      );
    default:
      return (
        <Txt size={11.5} weight={600} color={MUTED}>
          {STATE_LABEL[row.state]}
        </Txt>
      );
  }
}
