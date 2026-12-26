import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

export const REACTIONS = [
  '❤️',
  '🤑',
  '📈',
  '💯',
  '🙌',
  '🔥',
  '👀',
  '🙏',
  '😂',
  '👍',
  '🚀',
  '🎉',
  '🤯',
  '💡',
  '🫡',
  '😬',
] as const;

/** Scrollable reaction strip at the top of the long-press menu (groups + DMs). */
export function ReactionBar({
  active,
  onPick,
}: {
  active?: (emoji: string) => boolean;
  onPick: (emoji: string) => void;
}) {
  useTheme();
  return (
    <View
      style={{
        backgroundColor: tc('#232825', 'bg'),
        borderRadius: 30,
        borderWidth: 1,
        borderColor: tc('rgba(255,255,255,0.14)', 'line'),
        overflow: 'hidden',
      }}
    >
      <ScrollView
        horizontal
        style={{ flexGrow: 0 }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ padding: 6, gap: 4 }}
      >
        {REACTIONS.map((emoji) => (
          <Pressable
            key={emoji}
            onPress={() => {
              void Haptics.selectionAsync();
              onPick(emoji);
            }}
            accessibilityLabel={`React ${emoji}`}
            style={({ pressed }) => ({
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: active?.(emoji) ? tc('rgba(255,255,0,0.18)', 'bg') : 'transparent',
              transform: [{ scale: pressed ? 1.25 : 1 }],
            })}
          >
            <Txt size={23}>{emoji}</Txt>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
