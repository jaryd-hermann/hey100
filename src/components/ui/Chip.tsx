import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radii } from '@/theme/tokens';

import { Txt } from './Txt';
import { tc } from '@/theme/color';

export type ChipProps = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  size?: 'sm' | 'md';
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** A count rendered after the label, used by active filter chips. */
  count?: number;
  /** `verified` is the green selected/filled chip; `white` is an empty slot on a dark screen. */
  tone?: 'default' | 'accent' | 'pink' | 'blue' | 'cyan' | 'verified' | 'white';
  /** Outline only. The fill stays black and the label stays white. */
  outline?: string;
  style?: StyleProp<ViewStyle>;
};

export function Chip({
  label,
  selected,
  onPress,
  size = 'md',
  left,
  right,
  count,
  tone = 'default',
  outline,
  style,
}: ChipProps) {
  const { c, isDark } = useTheme();
  const height = size === 'sm' ? 30 : 36;

  const pink = tone === 'pink';
  const blue = tone === 'blue';
  const cyan = tone === 'cyan';
  const solid =
    tone === 'verified'
      ? { bg: tc('#00FF00', 'bg'), fg: tc('#0020A1', 'fg') }
      : tone === 'white'
        ? { bg: tc('#FFFFFF', 'bg'), fg: tc('#111111', 'fg') }
        : null;
  const bg = solid
    ? solid.bg
    : outline
      ? tc('#000000', 'bg')
      : selected
        ? c.ink
        : cyan
          ? tc('#00FFFF', 'bg')
          : pink
            ? tc('rgba(255, 182, 193, 0.32)', 'bg')
            : blue
              ? isDark
                ? tc('rgba(96, 165, 250, 0.22)', 'bg')
                : tc('rgba(59, 130, 246, 0.14)', 'bg')
              : tone === 'accent'
                ? c.soft
                : 'transparent';
  const fg = solid
    ? solid.fg
    : outline
      ? tc('#FFFFFF', 'fg')
      : selected
        ? c.bg
        : cyan
          ? tc('#000000', 'fg')
          : pink
            ? tc('#9A3B58', 'fg')
            : blue
              ? isDark
                ? tc('#93C5FD', 'fg')
                : tc('#1D4ED8', 'fg')
              : tone === 'accent'
                ? c.accentText
                : c.ink;

  const content = (
    <>
      {left}
      <Txt size={size === 'sm' ? 12 : 13} weight={500} color={fg}>
        {label}
        {count ? ` ${count}` : ''}
      </Txt>
      {right}
    </>
  );

  const box: ViewStyle = {
    height,
    borderRadius: radii.pill,
    paddingHorizontal: size === 'sm' ? 11 : 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: bg,
    borderWidth: outline ? 1.5 : 1,
    borderColor: solid
      ? solid.bg
      : outline
        ? outline
        : selected
          ? c.ink
          : cyan
            ? tc('#00FFFF', 'line')
            : pink
              ? tc('rgba(196, 90, 120, 0.28)', 'line')
              : blue
                ? isDark
                  ? tc('rgba(147, 197, 253, 0.35)', 'line')
                  : tc('rgba(37, 99, 235, 0.28)', 'line')
                : tone === 'accent'
                  ? 'transparent'
                  : c.line,
  };

  if (!onPress) return <View style={[box, style]}>{content}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [box, { opacity: pressed ? 0.7 : 1 }, style]}
    >
      {content}
    </Pressable>
  );
}
