import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';

import { publicUrl } from '@/lib/supabase';

import { Identicon } from './Identicon';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type Person = { id: string; name: string | null; avatar_path: string | null };

/** Overlapping round avatars; people without a photo get their identicon. */
export function AvatarStack({
  people,
  size = 32,
  ring = tc('#111111', 'bg'),
  ringWidth = 2,
}: {
  people: Person[];
  size?: number;
  ring?: string;
  ringWidth?: number;
}) {
  useTheme();
  return (
    <View style={{ flexDirection: 'row' }}>
      {people.map((person, i) => (
        <View
          key={person.id}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: ringWidth,
            borderColor: ring,
            marginLeft: i === 0 ? 0 : -size * 0.32,
            backgroundColor: tc('#3C3C3B', 'bg'),
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {person.avatar_path ? (
            <Image
              source={{ uri: publicUrl('avatars', person.avatar_path) }}
              style={{ width: size, height: size }}
            />
          ) : (
            <Identicon seed={person.id} size={size - ringWidth * 2} />
          )}
        </View>
      ))}
    </View>
  );
}
