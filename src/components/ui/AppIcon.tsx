import React from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { appHueColor } from '@/theme/oklch';

import { Identicon } from './Identicon';
import { Txt } from './Txt';
import { tc } from '@/theme/color';

export type AppIconProps = {
  /** Generated colour source when the app has no fetched icon. */
  hue: number;
  name: string;
  size?: number;
  uri?: string | null;
  style?: StyleProp<ViewStyle>;
};

/** App icons are generated per app from a hue until a store icon is fetched. */
export function AppIcon({ hue, name, size = 48, uri, style }: AppIconProps) {
  const { c } = useTheme();
  const radius = Math.round(size * 0.26);

  if (uri) {
    return (
      <View style={[{ borderRadius: radius, overflow: 'hidden' }, style]}>
        <Image source={{ uri }} style={{ width: size, height: size, backgroundColor: c.raised }} />
      </View>
    );
  }

  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: appHueColor(hue),
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Txt font="mono" weight={700} size={Math.round(size * 0.44)} color={tc('#0E100F', 'fg')}>
        {name.trim().charAt(0).toUpperCase()}
      </Txt>
    </View>
  );
}

export type AvatarProps = {
  name: string;
  /** Stable identicon source. Defaults to `name`; pass the @username when we have it. */
  seed?: string;
  size?: number;
  uri?: string | null;
  style?: StyleProp<ViewStyle>;
};

export function Avatar({ name, seed, size = 40, uri, style }: AvatarProps) {
  const { c } = useTheme();

  if (uri) {
    return (
      <View
        style={[{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }, style]}
      >
        <Image
          source={{ uri }}
          style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.raised }}
        />
      </View>
    );
  }

  return <Identicon seed={seed || name} size={size} style={style} />;
}
