import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';

import { publicUrl } from '@/lib/supabase';

import { Txt } from './Txt';

/** Round photo, or the first letter of the name on grey. */
export function Avatar({ name, path, size = 32, ring }: { name: string | null | undefined; path: string | null | undefined; size?: number; ring?: string }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#3C3C3B',
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
      }}
    >
      {path ? (
        <Image source={{ uri: publicUrl('avatars', path) }} style={{ width: size, height: size }} />
      ) : (
        <Txt size={size * 0.42} weight={700} color="#FFFFFF">
          {(name || '?').slice(0, 1).toUpperCase()}
        </Txt>
      )}
    </View>
  );
}
