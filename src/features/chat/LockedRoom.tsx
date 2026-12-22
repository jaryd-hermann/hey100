import { BlurView } from 'expo-blur';
import React from 'react';
import { View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';

const STAND_IN = [0.62, 0.78, 0.5, 0.86, 0.58, 0.72, 0.66, 0.8, 0.54, 0.7];

/**
 * Today before you answer: the whole room shows stand-in bubbles under one blur
 * (never real answers, so nothing leaks), with the unlock chip on top.
 * Older days sit above it; scroll up to reach them.
 */
export function LockedRoom({
  label,
  height,
  chipTop,
}: {
  label: string;
  height: number;
  chipTop?: number;
}) {
  return (
    <View
      style={{
        height: Math.max(height - 16, 320),
        overflow: 'hidden',
        paddingHorizontal: 14,
        paddingTop: 16,
        gap: 14,
      }}
    >
      {STAND_IN.map((w, i) => (
        <View key={i} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: tc('#3C3C3B', 'bg'),
              }}
            />
            <View
              style={{
                width: 70 + (i % 3) * 24,
                height: 10,
                borderRadius: 5,
                backgroundColor: tc('#2A2E2B', 'bg'),
              }}
            />
          </View>
          <View
            style={{
              marginLeft: 36,
              width: `${w * 88}%`,
              height: 34 + (i % 3) * 16,
              borderRadius: 16,
              backgroundColor: tc(htg.otherBubble, 'bg'),
            }}
          />
        </View>
      ))}
      <BlurView
        intensity={34}
        tint="dark"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: chipTop == null ? 'center' : 'flex-start',
          paddingTop: chipTop,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 7,
            paddingHorizontal: 18,
            height: 42,
            borderRadius: 21,
            backgroundColor: tc('#FFFFFF', 'bg'),
            shadowColor: '#000',
            shadowOpacity: 0.5,
            shadowRadius: 0,
            shadowOffset: { width: 0, height: 3 },
          }}
        >
          <Glyph source={glyphs.lockSolid} size={14} color={tc('#111111', 'fg')} />
          <Txt size={14.5} weight={700} color={tc('#111111', 'fg')}>
            {label}
          </Txt>
        </View>
      </View>
    </View>
  );
}
