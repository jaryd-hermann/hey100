import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { formatMoney } from '@/features/bounties/api';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';

import { usePeekPool } from './api';

/** [E6] Jaryd's Peek Pool card: live pool for the group, opens Earn → Peek Pool. */
export function PoolDmCard({ url }: { url: string }) {
  const router = useRouter();
  const on = useFlag('peek_pool');
  const group = url.match(/[?&]group=([0-9a-f-]{36})/i)?.[1] ?? null;
  const pool = usePeekPool(group, { enabled: on && !!group });
  const p = pool.data;
  const days = p?.chart.slice(-12) ?? [];
  const max = Math.max(1, ...days.map((d) => d.peeks + d.eavesdrops));

  return (
    <Pressable
      onPress={() => router.dismissTo({ pathname: '/(tabs)/earn', params: { tab: 'pool', ...(group ? { group } : {}) } })}
      accessibilityRole="link"
      accessibilityLabel="Open Peek Pool in Earn"
      style={({ pressed }) => ({
        width: 270,
        padding: 14,
        borderRadius: 18,
        backgroundColor: htg.pool,
        borderWidth: 2,
        borderColor: '#111111',
        shadowColor: '#000000',
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: pressed ? 1 : 4 },
        transform: [{ translateY: pressed ? 3 : 0 }],
        gap: 10,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: htg.yours,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Glyph source={glyphs.coin} size={20} color="#111111" />
        </View>
        <View>
          <Txt size={15} weight={700} color="#FFFFFF">
            Peek Pool
          </Txt>
          {p?.group ? (
            <Txt size={11.5} color={htg.poolSoft}>
              {p.group.label}
            </Txt>
          ) : null}
        </View>
      </View>
      {days.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 34 }}>
          {days.map((d) => (
            <View
              key={d.date}
              style={{
                flex: 1,
                height: Math.max(3, Math.round(((d.peeks + d.eavesdrops) / max) * 34)),
                borderRadius: 2,
                backgroundColor: 'rgba(255,255,255,0.55)',
              }}
            />
          ))}
        </View>
      ) : null}
      {p ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size={12} color={htg.poolSoft}>
            <Txt size={12} weight={700} color={htg.verified}>
              {formatMoney(p.pool_cents)}
            </Txt>{' '}
            pool
          </Txt>
          <Txt size={12} color={htg.poolSoft}>
            {p.reads} {p.reads === 1 ? 'peek' : 'peeks'} this month
          </Txt>
        </View>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingTop: 9,
          borderTopWidth: 1,
          borderTopColor: 'rgba(255,255,255,0.25)',
        }}
      >
        <Txt size={13.5} weight={700} color="#FFFFFF">
          Open in Earn
        </Txt>
        <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}
