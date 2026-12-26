import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';

import { publicUrl } from '@/lib/supabase';

import { Identicon } from './Identicon';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** Round photo, or a pixel identicon seeded by the user id (falls back to the name). */
export function Avatar({
  name,
  path,
  seed,
  size = 32,
  ring,
  ringWidth = 2,
}: {
  name: string | null | undefined;
  path: string | null | undefined;
  seed?: string | null;
  size?: number;
  ring?: string;
  ringWidth?: number;
}) {
  useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: tc('#232624', 'bg'),
        overflow: 'hidden',
        borderWidth: ring ? ringWidth : 0,
        borderColor: ring,
      }}
    >
      {path ? (
        <Image source={{ uri: publicUrl('avatars', path) }} style={{ width: size, height: size }} />
      ) : (
        <Identicon seed={seed || name || '?'} size={size - (ring ? ringWidth * 2 : 0)} />
      )}
    </View>
  );
}
