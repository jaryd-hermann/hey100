import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';

import type { GroupDay } from './api';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** "2026-11-24" → "TUE 24 NOV", read as a calendar date (no timezone shift). */
export function dayLabel(date: string, today?: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const text = dt
    .toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    })
    .replace(',', '')
    .toUpperCase();
  return date === today ? `TODAY · ${text}` : text;
}

/** Question card that opens each day. Locked days stay a card with counts only. */
export function DayDivider({
  day,
  today,
  onUnlock,
  onOpen,
}: {
  day: GroupDay;
  today?: string;
  onUnlock?: (day: GroupDay) => void;
  /** Readable days open their question page. */
  onOpen?: (day: GroupDay) => void;
}) {
  useTheme();
  const isToday = day.date === today;
  const open = day.readable && onOpen ? () => onOpen(day) : undefined;
  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 18, paddingBottom: 8 }}>
      <Pressable
        onPress={open}
        disabled={!open}
        accessibilityRole={open ? 'button' : undefined}
        style={({ pressed }) => ({
          opacity: pressed ? 0.8 : 1,
          backgroundColor: tc('#000000', 'bg'),
          borderRadius: 18,
          borderWidth: 1.5,
          borderColor: isToday ? tc(htg.yours, 'line') : tc('rgba(232,236,231,0.18)', 'line'),
          padding: 14,
          gap: 6,
        })}
      >
        <Txt
          font="mono"
          size={11}
          weight={700}
          color={isToday ? tc(htg.yours, 'fg') : tc('#8E968F', 'fg')}
          tracking={1}
        >
          {dayLabel(day.date, today)}
        </Txt>
        <Txt
          font="mono"
          size={16}
          weight={500}
          color={tc('#FFFFFF', 'fg')}
          lh={1.3}
          tracking={-0.3}
        >
          {day.text}
        </Txt>
        {day.asked_by ? (
          <Txt size={12} color={tc('#8E968F', 'fg')}>
            Asked by {day.asked_by}
          </Txt>
        ) : null}
        {!day.readable ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 6,
            }}
          >
            <Txt font="mono" size={11.5} color={tc('#8E968F', 'fg')}>
              {day.answers} answers · {day.replies} replies
            </Txt>
            {onUnlock ? (
              <Pressable
                onPress={() => onUnlock(day)}
                accessibilityRole="button"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  backgroundColor: tc(htg.yours, 'bg'),
                  paddingHorizontal: 12,
                  height: 32,
                  borderRadius: 16,
                }}
              >
                <Ionicons name="lock-closed" size={12} color={onYours(htg.yoursInk)} />
                <Txt size={13} weight={700} color={onYours(htg.yoursInk)}>
                  Answer to unlock
                </Txt>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Txt font="mono" size={11.5} color={tc('#8E968F', 'fg')}>
            {day.answers} {day.answers === 1 ? 'answer' : 'answers'} · {day.replies}{' '}
            {day.replies === 1 ? 'reply' : 'replies'}
            {open ? ' ›' : ''}
          </Txt>
        )}
      </Pressable>
    </View>
  );
}

/** [R5] Today's question in the feed once you've answered, above the first answer. Opens every answer. */
export function TodayCard({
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
    <View style={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 8 }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityHint="Opens every answer to this question"
        style={({ pressed }) => ({
          backgroundColor: tc(htg.yours, 'bg'),
          borderRadius: 18,
          borderWidth: 2,
          borderColor: tc('#111111', 'line'),
          paddingHorizontal: 14,
          paddingVertical: 12,
          gap: 7,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Txt font="mono" size={10.5} weight={600} color={onYours('#3A3A14', 'rgba(255,255,255,0.78)')} tracking={1}>
          {dayLabel(day.date, today)}
        </Txt>
        <Txt
          font="mono"
          size={16}
          weight={500}
          color={onYours()}
          lh={1.25}
          tracking={-0.4}
        >
          {day.text}
        </Txt>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Txt size={12} weight={600} color={onYours()}>
            {day.answers} answered{day.answered ? ' · you answered \u2713' : ''}
          </Txt>
          <Txt size={12} weight={700} color={onYours()}>
            Answers ›
          </Txt>
        </View>
      </Pressable>
    </View>
  );
}

export function NewDivider() {
  useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}
    >
      <View style={{ flex: 1, height: 1, backgroundColor: tc(htg.yours, 'bg') }} />
      <Txt font="mono" size={10.5} weight={700} color={tc(htg.yours, 'fg')} tracking={1}>
        NEW
      </Txt>
      <View style={{ flex: 1, height: 1, backgroundColor: tc(htg.yours, 'bg') }} />
    </View>
  );
}
