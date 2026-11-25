import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Identicon } from '@/components/ui/Identicon';
import { useTheme } from '@/theme/ThemeProvider';

/** Avatar (round) or product icon (rounded square) picker with a "+" badge. */
export function ImageTile({
  uri,
  shape,
  onPress,
  size = 96,
  badge = 'green',
  seed,
}: {
  uri: string | null;
  shape: 'round' | 'square';
  onPress: () => void;
  size?: number;
  badge?: 'green' | 'white';
  /** Round tiles without a photo show this user's identicon. */
  seed?: string;
}) {
  const white = badge === 'white';
  const { c } = useTheme();
  const radius = shape === 'round' ? size / 2 : size * 0.24;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shape === 'round' ? 'Choose a photo' : 'Choose a product icon'}
      onPress={onPress}
      style={({ pressed }) => ({ width: size, height: size, opacity: pressed ? 0.8 : 1 })}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: c.raised,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" />
        ) : shape === 'round' && seed ? (
          <Identicon seed={seed} size={size} />
        ) : (
          <Ionicons name={shape === 'round' ? 'person' : 'cube-outline'} size={size * 0.4} color={c.muted} />
        )}
      </View>
      <View
        style={{
          position: 'absolute',
          right: -2,
          bottom: -2,
          width: 30,
          height: 30,
          borderRadius: 15,
          backgroundColor: white ? '#FFFFFF' : '#00FF00',
          borderWidth: 2,
          borderColor: c.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={uri ? 'pencil' : 'add'} size={uri ? 14 : 19} color={white ? '#111111' : '#0020A1'} />
      </View>
    </Pressable>
  );
}
