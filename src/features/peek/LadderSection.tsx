import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';

import type { Ladder, LadderRow } from './useLadder';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const MUTED = '#8E968F';
const OTHERS_PREVIEW = 2;

/** [R3] "htg.ladder" card (your category) plus "Other categories" with See all. */
export function LadderSection({ ladder }: { ladder: Ladder }) {
  useTheme();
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
            borderColor: tc('rgba(232,236,231,0.28)', 'line'),
            backgroundColor: tc('#121412', 'bg'),
          }}
        >
          <Header
            title="htg.ladder"
            right={ladder.category_label ? `${ladder.category_label} · suggested` : 'suggested'}
          />
          {ladder.own.map((row, i) => (
            <React.Fragment key={row.group_id ?? row.label}>
              {i > 0 ? <Divider /> : null}
              <LadderItem row={row} />
            </React.Fragment>
          ))}
        </View>
      ) : null}

      {ladder.others.length ? (
        <View style={{ gap: 2 }}>
          <Header
            title="Other categories"
            right={
              ladder.others.length > OTHERS_PREVIEW ? (showAll ? 'Show less' : 'See all ›') : null
            }
            onPress={() => setShowAll((v) => !v)}
          />
          {others.map((row, i) => (
            <React.Fragment key={row.group_id ?? row.label}>
              {i > 0 ? <Divider /> : null}
              <LadderItem row={row} />
            </React.Fragment>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Header({
  title,
  right,
  onPress,
}: {
  title: string;
  right: string | null;
  onPress?: () => void;
}) {
  useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        paddingHorizontal: 6,
        paddingVertical: 2,
      }}
    >
      <Txt font="mono" size={15} weight={600} tracking={-0.3}>
        {title}
      </Txt>
      {right ? (
        <Txt size={12} color={tc(MUTED, 'fg')} onPress={onPress} suppressHighlighting>
          {right}
        </Txt>
      ) : null}
    </View>
  );
}

/** Hairline between rows, starting after the lock circle. */
function Divider() {
  useTheme();
  return (
    <View
      style={{
        height: 1,
        marginLeft: 74,
        marginRight: 10,
        backgroundColor: tc('rgba(232,236,231,0.12)', 'bg'),
      }}
    />
  );
}

function LadderItem({ row }: { row: LadderRow }) {
  useTheme();
  const router = useRouter();
  return (
    <Pressable
      disabled={!row.group_id}
      onPress={() =>
        row.group_id && router.push({ pathname: '/group/[id]', params: { id: row.group_id } })
      }
      accessibilityRole="button"
      accessibilityLabel={`${row.label}, ${STATE_LABEL[row.state]}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 16,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: tc('#000000', 'bg'),
          borderWidth: 1.5,
          borderColor: tc('rgba(255,255,255,0.55)', 'line'),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Glyph source={glyphs.lockSolid} size={22} color={tc('#FFFFFF', 'fg')} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt
            size={15}
            weight={700}
            color={tc('#FFFFFF', 'fg')}
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {row.label}
          </Txt>
          {row.state === 'eavesdropping' ? (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 6,
                backgroundColor: tc(htg.eavesdrop, 'bg'),
              }}
            >
              <Txt font="mono" size={8.5} weight={700} color="#FFFFFF">
                EAVESDROPPING
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt size={12.5} color={tc(MUTED, 'fg')} lh={1.35}>
          {row.state === 'empty'
            ? 'No founders here yet'
            : (row.question ?? 'Today\u2019s question is on its way')}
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

/** Every populated group above offers the peek; the group screen explains what that takes on your plan. */
function StateBadge({ row }: { row: LadderRow }) {
  useTheme();
  if (row.state === 'empty') return null;
  if (row.state === 'eavesdropping')
    return (
      <View
        style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tc(htg.eavesdrop, 'bg') }}
      />
    );
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 28,
        paddingHorizontal: 10,
        borderRadius: 14,
        backgroundColor: tc('#FFFFFF', 'bg'),
      }}
    >
      <Glyph source={glyphs.eye} size={14} color={tc('#111111', 'fg')} />
      <Txt size={11.5} weight={700} color={tc('#111111', 'fg')}>
        {row.state === 'peeked_today' ? 'Open' : 'Peek'}
      </Txt>
    </View>
  );
}
