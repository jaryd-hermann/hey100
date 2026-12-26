import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { formatXp } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

import type { GroupDay } from './api';
import { dayLabel } from './DayDivider';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** A past question: date, text, who answered, answers and answer XP. */
export function QuestionRow({
  day,
  today,
  onPress,
}: {
  day: GroupDay;
  today?: string;
  onPress: () => void;
}) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 8,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {day.readable ? null : (
          <Glyph source={glyphs.lockSolid} size={11} color={tc('#8E968F', 'fg')} />
        )}
        <Txt
          font="mono"
          size={10.5}
          weight={700}
          color={day.date === today ? tc(htg.yours, 'fg') : tc('#8E968F', 'fg')}
          tracking={1}
        >
          {dayLabel(day.date, today)}
        </Txt>
      </View>
      <Txt
        font="mono"
        size={15}
        weight={500}
        color={tc('#FFFFFF', 'fg')}
        lh={1.3}
        tracking={-0.3}
        numberOfLines={3}
      >
        {day.text}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {day.faces.length ? (
          <AvatarStack people={day.faces} size={20} ring={tc('#0E100F', 'bg')} ringWidth={1.5} />
        ) : null}
        <Txt size={12.5} color={tc('#C9CEC8', 'fg')} style={{ flex: 1 }} numberOfLines={1}>
          {day.answers} {day.answers === 1 ? 'answer' : 'answers'}
          {day.replies ? ` · ${day.replies} ${day.replies === 1 ? 'reply' : 'replies'}` : ''}
        </Txt>
        {day.power_cents > 0 ? (
          <Txt font="mono" size={12} weight={700} color={tc(htg.yours, 'fg')}>
            {formatXp(day.power_cents)} XP
          </Txt>
        ) : null}
        <Ionicons name="chevron-forward" size={15} color={tc('#5E655F', 'fg')} />
      </View>
    </Pressable>
  );
}
