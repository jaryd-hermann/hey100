import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';

import { formatMoney, maxPayout, useBountiesBoard } from './api';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** [B0] Chats entry: only with the flag on, the server switch on and a live bounty. */
export function BountiesBanner() {
  useTheme();
  const on = useFlag('bounties');
  const router = useRouter();
  const board = useBountiesBoard({ enabled: on });
  const b = board.data;
  if (!on || !b?.enabled || !b.items.length) return null;
  const top = maxPayout(b);

  return (
    <Pressable
      onPress={() => router.push('/bounties')}
      accessibilityRole="button"
      accessibilityLabel={`Bounties. Earn up to ${formatMoney(top)}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 11,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 10,
        borderRadius: 16,
        backgroundColor: tc(htg.bounty, 'bg'),
        borderWidth: 2,
        borderColor: tc('#111111', 'line'),
        shadowColor: '#000000',
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: pressed ? 1 : 3 },
        transform: [{ translateY: pressed ? 2 : 0 }],
      })}
    >
      <Glyph source={glyphs.coin} size={26} color={tc(htg.bountyInk, 'fg')} />
      <View style={{ flex: 1, gap: 1 }}>
        <Txt size={14} weight={700} color={tc(htg.bountyInk, 'fg')}>
          {top ? `Bounties \u00B7 earn up to ${formatMoney(top)}` : 'Bounties'}
        </Txt>
        <Txt size={12} color={tc(htg.bountyInk, 'fg')}>
          Bring in founders with verified revenue
        </Txt>
      </View>
      <Txt size={18} weight={700} color={tc(htg.bountyInk, 'fg')}>
        ›
      </Txt>
    </Pressable>
  );
}
