import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, View, type TextStyle } from 'react-native';

import { fonts } from '@/theme/tokens';

type Props = {
  text: string;
  color: string;
  size?: number;
  tracking?: number;
  lh?: number;
  /** Letter index offset when chaining multiple animated segments in one title. */
  startIndex?: number;
  /** Delay in ms between consecutive characters. */
  stagger?: number;
};

/**
 * Word-preserving letter-by-letter appear animation for onboarding step titles.
 * Groups characters inside nowrap word rows so lines wrap at word boundaries.
 */
export function AnimatedTitle({
  text,
  color,
  size = 30,
  tracking = -1.4,
  lh = 1.12,
  startIndex = 0,
  stagger = 22,
}: Props) {
  const tokens = useMemo(() => {
    const out: { key: string; chars: { ch: string; idx: number }[] }[] = [];
    let idx = startIndex;
    // Split keeping trailing spaces attached to each word so flex-wrap stays natural.
    const parts = text.match(/\S+\s*|\s+/g) ?? [];
    parts.forEach((part, wi) => {
      const chars = Array.from(part).map((ch) => ({ ch, idx: idx++ }));
      out.push({ key: `${wi}-${part}`, chars });
    });
    return { tokens: out, total: idx - startIndex };
  }, [text, startIndex]);

  const anims = useRef<Animated.Value[]>([]);
  if (anims.current.length !== tokens.total) {
    anims.current = Array.from({ length: tokens.total }, () => new Animated.Value(0));
  }

  useEffect(() => {
    const values = anims.current;
    values.forEach((v) => v.setValue(0));
    const stepDelay = values.length > 28 ? Math.max(12, Math.floor(620 / values.length)) : stagger;
    const animations = values.map((v, i) =>
      Animated.timing(v, {
        toValue: 1,
        duration: 260,
        delay: (startIndex + i) * stepDelay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    const run = Animated.parallel(animations);
    run.start();
    return () => run.stop();
  }, [text, startIndex, stagger, tokens.total]);

  const textStyle: TextStyle = {
    fontFamily: fonts.monoMedium,
    fontSize: size,
    lineHeight: Math.round(size * lh),
    letterSpacing: tracking,
    color,
    includeFontPadding: false,
  };

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={text}
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' }}
    >
      {tokens.tokens.map((word) => (
        <View
          key={word.key}
          importantForAccessibility="no-hide-descendants"
          style={{ flexDirection: 'row', flexWrap: 'nowrap' }}
        >
          {word.chars.map(({ ch, idx }) => {
            const v = anims.current[idx - startIndex];
            const translateY = v.interpolate({
              inputRange: [0, 1],
              outputRange: [10, 0],
            });
            return (
              <Animated.Text
                key={idx}
                style={[
                  textStyle,
                  {
                    opacity: v,
                    transform: [{ translateY }],
                  },
                ]}
              >
                {ch}
              </Animated.Text>
            );
          })}
        </View>
      ))}
    </View>
  );
}
