import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';

import { publicUrl } from '@/lib/supabase';

import { Txt } from './Txt';

type Person = { id: string; name: string; avatar_path: string | null };

/** Overlapping round avatars; people without a photo get their initial. */
export function AvatarStack({ people, size = 32, ring = '#111111' }: { people: Person[]; size?: number; ring?: string }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {people.map((person, i) => (
        <View
          key={person.id}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 2,
            borderColor: ring,
            marginLeft: i === 0 ? 0 : -size * 0.32,
            backgroundColor: '#3C3C3B',
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {person.avatar_path ? (
            <Image source={{ uri: publicUrl('avatars', person.avatar_path) }} style={{ width: size, height: size }} />
          ) : (
            <Txt size={size * 0.42} weight={700} color="#FFFFFF">
              {(person.name || '?').slice(0, 1).toUpperCase()}
            </Txt>
          )}
        </View>
      ))}
    </View>
  );
}
