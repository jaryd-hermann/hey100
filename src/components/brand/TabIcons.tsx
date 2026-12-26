import { Image, type ImageSource } from 'expo-image';
import React from 'react';

import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

export type TabIconProps = {
  size?: number;
  active?: boolean;
};

/** Black on the yellow active pill; dimmed white when idle. */
function TabGlyph({ source, size = 20, active }: TabIconProps & { source: ImageSource }) {
  useTheme();
  return (
    <Image
      source={source}
      style={{ width: size, height: size, opacity: active ? 1 : 0.6 }}
      contentFit="contain"
      tintColor={active ? tc(htg.yoursInk, 'fg') : tc('#FFFFFF', 'fg')}
    />
  );
}

export function ChatsIcon(props: TabIconProps) {
  return <TabGlyph {...props} source={require('../../../assets/images/glyphs/message.png')} />;
}

export function QuestionsIcon(props: TabIconProps) {
  return <TabGlyph {...props} source={require('../../../assets/images/glyphs/bullet-list.png')} />;
}

export function TldrIcon(props: TabIconProps) {
  return <TabGlyph {...props} source={require('../../../assets/images/glyphs/sparkles.png')} />;
}

export function BountiesIcon(props: TabIconProps) {
  return <TabGlyph {...props} source={require('../../../assets/images/glyphs/coin.png')} />;
}
