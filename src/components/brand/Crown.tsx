import React from 'react';
import { View } from 'react-native';

import { htg } from '@/theme/tokens';

import { Glyph, glyphs } from './Glyph';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** Pink crown beside a name: highest verified MRR in the group. */
export function Crown({ size = 14 }: { size?: number }) {
  useTheme();
  return (
    <View accessible accessibilityLabel="Top revenue in the group">
      <Glyph source={glyphs.crown} size={size} color={tc(htg.crown, 'fg')} />
    </View>
  );
}
