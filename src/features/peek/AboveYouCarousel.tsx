import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';

import type { Ladder, LadderRow } from './useLadder';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const MAX_CARDS = 6;

/** Groups above you that answered today, your category first. */
export function answeredAbove(ladder: Ladder | undefined): LadderRow[] {
  if (!ladder) return [];
  return [...ladder.own, ...ladder.others]
    .filter((r) => r.group_id && r.answers_today > 0)
    .slice(0, MAX_CARDS);
}

/** You can already read it: peeked today, or Ultimate's eavesdrop. */
const locked = (row: LadderRow) => row.state !== 'peeked_today' && row.state !== 'eavesdropping';

/** [R5] "Answered today above you": swipeable peek cards in the group chat once you've answered. */
export function AboveYouCarousel({ rows }: { rows: LadderRow[] }) {
  useTheme();
  const router = useRouter();
  return (
    <View
      style={{
        gap: 8,
        paddingVertical: 12,
        marginVertical: 8,
        backgroundColor: tc('#131614', 'bg'),
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: tc('rgba(232,236,231,0.08)', 'line'),
      }}
    >
      <View
        style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 14 }}
      >
        <Txt font="mono" size={10.5} weight={600} color={tc(htg.verified, 'fg')} tracking={1}>
          ANSWERED TODAY ABOVE YOU
        </Txt>
        <Txt
          size={12}
          weight={600}
          color={tc('#8E968F', 'fg')}
          onPress={() => router.dismissTo('/(tabs)/chats')}
          suppressHighlighting
        >
          Ladder ›
        </Txt>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}
      >
        {rows.map((row) => (
          <Pressable
            key={row.group_id}
            onPress={() =>
              row.group_id && router.push({ pathname: '/group/[id]', params: { id: row.group_id } })
            }
            accessibilityRole="button"
            accessibilityLabel={`Peek ${row.label}`}
            style={({ pressed }) => ({
              width: 200,
              padding: 12,
              gap: 7,
              borderRadius: 16,
              backgroundColor: tc('#000000', 'bg'),
              borderWidth: 1,
              borderColor: tc('rgba(232,236,231,0.18)', 'line'),
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {locked(row) ? (
                <Glyph source={glyphs.lockSolid} size={12} color={tc('#FFFFFF', 'fg')} />
              ) : null}
              <Txt
                font="mono"
                size={13}
                weight={700}
                color={tc('#FFFFFF', 'fg')}
                numberOfLines={1}
                style={{ flex: 1 }}
              >
                {row.label}
              </Txt>
            </View>
            <Txt
              size={13}
              lh={1.35}
              color={tc('#E8ECE7', 'fg')}
              numberOfLines={3}
              style={{ flex: 1 }}
            >
              {row.question ?? 'Today\u2019s question is on its way'}
            </Txt>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              {row.faces?.length ? (
                <AvatarStack
                  people={row.faces}
                  size={22}
                  ring={tc('#000000', 'bg')}
                  ringWidth={1.5}
                />
              ) : (
                <View />
              )}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  height: 26,
                  paddingHorizontal: 10,
                  borderRadius: 13,
                  backgroundColor: tc('#FFFFFF', 'bg'),
                }}
              >
                <Glyph source={glyphs.eye} size={14} color={tc('#111111', 'fg')} />
                <Txt size={11.5} weight={700} color={tc('#111111', 'fg')}>
                  {locked(row) ? 'Peek' : 'Open'}
                </Txt>
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
