import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';

import { publicUrl } from '@/lib/supabase';

import { Identicon } from './Identicon';

/** Round photo, or a pixel identicon seeded by the user id (falls back to the name). */
export function Avatar({
  name,
  path,
  seed,
  size = 32,
  ring,
}: {
  name: string | null | undefined;
  path: string | null | undefined;
  seed?: string | null;
  size?: number;
  ring?: string;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#232624',
        overflow: 'hidden',
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
      }}
    >
      {path ? (
        <Image source={{ uri: publicUrl('avatars', path) }} style={{ width: size, height: size }} />
      ) : (
        <Identicon seed={seed || name || '?'} size={size - (ring ? 4 : 0)} />
      )}
    </View>
  );
}
