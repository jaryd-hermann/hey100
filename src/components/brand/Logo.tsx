import { Image } from 'expo-image';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Txt } from '../ui/Txt';

const WORDMARK = require('../../../assets/images/brand/wordmark.png');
/** 1024×133 source. */
const RATIO = 1024 / 133;

export type WordmarkProps = {
  /** Roughly the old letter size; the image is `size × 1.15` tall. */
  size?: number;
  /** Exact width instead (the boot screen matches the native splash at 240). */
  width?: number;
  style?: StyleProp<ViewStyle>;
};

/** `HTG` plus the green `.CHAT` bubble, from the brand PNG. */
export function Wordmark({ size = 34, width, style }: WordmarkProps) {
  const w = width ?? size * 1.15 * RATIO;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="htg.chat" style={style}>
      <Image source={WORDMARK} style={{ width: w, height: w / RATIO }} contentFit="contain" />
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
