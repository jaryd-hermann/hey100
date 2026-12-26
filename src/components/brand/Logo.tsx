import { Image } from 'expo-image';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

import { Txt } from '../ui/Txt';

const WORDMARK_DARK = require('../../../assets/images/brand/wordmark.png');
const WORDMARK_LIGHT = require('../../../assets/images/brand/wordmark-light.png');
/** 1024×133 source. */
const RATIO = 1024 / 133;

export type WordmarkProps = {
  /** Roughly the old letter size; the image is `size × 1.15` tall. */
  size?: number;
  /** Exact width instead (the boot screen matches the native splash at 240). */
  width?: number;
  /** Force the white-on-dark variant (e.g. dark splash/boot screen). */
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** `HTG` plus the green `.CHAT` bubble, from the brand PNG. */
export function Wordmark({ size = 34, width, dark, style }: WordmarkProps) {
  const { isDark } = useTheme();
  const w = width ?? size * 1.15 * RATIO;
  const source = dark || isDark ? WORDMARK_DARK : WORDMARK_LIGHT;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="htg.chat" style={style}>
      <Image source={source} style={{ width: w, height: w / RATIO }} contentFit="contain" />
    </View>
  );
}

/** In-app header row: wordmark, optional screen title, and a right slot. */
export function HeaderLogo({ title, right }: { title?: string; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexGrow: 1, flexBasis: 'auto' }}>
      <Wordmark size={22} />
      {title ? (
        <Txt font="mono" size={17} weight={500} style={{ flex: 1 }} numberOfLines={1}>
          {title}
        </Txt>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      {right}
    </View>
  );
}
