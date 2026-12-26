import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

import { weekRange, type GroupRecapSummary } from './api';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** [WR1] Weekly recap card at the top of the group chat. */
export function RecapCard({ recap, onPress }: { recap: GroupRecapSummary; onPress: () => void }) {
  useTheme();
  const s = recap.stats;
  const big = s.new_members > 0 || s.peeks >= 20;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="See your weekly recap"
      style={({ pressed }) => ({
        marginHorizontal: 14,
        marginVertical: 8,
        padding: 14,
        borderRadius: 18,
        backgroundColor: tc(htg.recap, 'bg'),
        borderWidth: 2,
        borderColor: tc('#111111', 'line'),
        shadowColor: '#000000',
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: pressed ? 1 : 4 },
        transform: [{ translateY: pressed ? 3 : 0 }],
        gap: 10,
      })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc(htg.verified, 'fg')}>
          WEEKLY RECAP · {weekRange(s.week_start, s.week_end).toUpperCase()}
        </Txt>
        <Txt size={11.5} weight={600} color={tc(htg.recapSoft, 'fg')}>
          from htg.chat
        </Txt>
      </View>
      <Txt font="mono" size={18} weight={500} lh={1.2} tracking={-0.7} color={tc('#FFFFFF', 'fg')}>
        {big ? 'Your group had a big week.' : 'Your group\u2019s week.'}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Tile value={`+${s.new_members}`} label="new members" />
        <Tile value={formatMrr(s.xp_cents)} label="combined XP" />
        <Tile value={String(s.peeks)} label="peeks in" />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt size={13.5} weight={700} color={tc('#FFFFFF', 'fg')}>
          See your recap
        </Txt>
        <Ionicons name="chevron-forward" size={16} color={tc('#FFFFFF', 'fg')} />
      </View>
    </Pressable>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  useTheme();
  return (
    <View
      style={{
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 9,
        borderRadius: 12,
        backgroundColor: tc('rgba(255,255,255,0.1)', 'bg'),
        gap: 1,
      }}
    >
      <Txt font="mono" size={16} weight={600} color={tc(htg.verified, 'fg')} numberOfLines={1}>
        {value}
      </Txt>
      <Txt size={10.5} color={tc(htg.recapSoft, 'fg')}>
        {label}
      </Txt>
    </View>
  );
}
