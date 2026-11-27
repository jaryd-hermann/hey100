import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { useTheme } from '@/theme/ThemeProvider';

export const REACTIONS = ['❤️', '🤑', '📈', '💯', '🙌', '🔥', '👀', '🙏', '😂', '👍', '🚀', '🎉', '🤯', '💡', '🫡', '😬'] as const;

/** Scrollable reaction strip at the top of the long-press menu (groups + DMs). */
export function ReactionBar({ active, onPick }: { active?: (emoji: string) => boolean; onPick: (emoji: string) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c.raised, borderRadius: 28, overflow: 'hidden' }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 6, gap: 2 }}>
        {REACTIONS.map((emoji) => (
          <Pressable
            key={emoji}
            onPress={() => {
              void Haptics.selectionAsync();
              onPick(emoji);
            }}
            accessibilityLabel={`React ${emoji}`}
            style={({ pressed }) => ({
              width: 48,
              height: 48,
              borderRadius: 24,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: active?.(emoji) ? c.surface : 'transparent',
              transform: [{ scale: pressed ? 1.25 : 1 }],
            })}
          >
            <Txt size={26}>{emoji}</Txt>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
