import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

import type { GroupDay } from './api';
import { dayLabel } from './DayDivider';

/** A past question: date, text, who answered, answers and answer power. */
export function QuestionRow({
  day,
  today,
  onPress,
}: {
  day: GroupDay;
  today?: string;
  onPress: () => void;
}) {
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
        {day.readable ? null : <Glyph source={glyphs.lockSolid} size={11} color="#8E968F" />}
        <Txt
          font="mono"
          size={10.5}
          weight={700}
          color={day.date === today ? htg.yours : '#8E968F'}
          tracking={1}
        >
          {dayLabel(day.date, today)}
        </Txt>
      </View>
      <Txt
        font="mono"
        size={15}
        weight={500}
        color="#FFFFFF"
        lh={1.3}
        tracking={-0.3}
        numberOfLines={3}
      >
        {day.text}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {day.faces.length ? (
          <AvatarStack people={day.faces} size={20} ring="#0E100F" ringWidth={1.5} />
        ) : null}
        <Txt size={12.5} color="#C9CEC8" style={{ flex: 1 }} numberOfLines={1}>
          {day.answers} {day.answers === 1 ? 'answer' : 'answers'}
          {day.replies ? ` · ${day.replies} ${day.replies === 1 ? 'reply' : 'replies'}` : ''}
        </Txt>
        {day.power_cents > 0 ? (
          <Txt font="mono" size={12} weight={700} color={htg.yours}>
            {formatMrr(day.power_cents)} power
          </Txt>
        ) : null}
        <Ionicons name="chevron-forward" size={15} color="#5E655F" />
      </View>
    </Pressable>
  );
}
