import React from 'react';
import { View } from 'react-native';

import { htg } from '@/theme/tokens';

import { Glyph, glyphs } from './Glyph';

/** Pink crown beside a name: highest verified MRR in the group. */
export function Crown({ size = 14 }: { size?: number }) {
  return (
    <View accessible accessibilityLabel="Top revenue in the group">
      <Glyph source={glyphs.crown} size={size} color={htg.crown} />
    </View>
  );
}
