import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { BOUNTIES_KEY, useBountiesBoard } from '@/features/bounties/api';
import { Board } from '@/features/bounties/Board';
import { MUTED } from '@/features/bounties/parts';
import { PEEK_POOL_KEY } from '@/features/peekPool/api';
import { Pill } from '@/features/peekPool/parts';
import { PayoutsPane } from '@/features/peekPool/PayoutsPane';
import { PoolPane } from '@/features/peekPool/PoolPane';
import { useFlag } from '@/lib/flags';
import { htg, layout } from '@/theme/tokens';

type Tab = 'bounties' | 'pool' | 'payouts';

/** [E1] Earn cash: Bounties (default) / Peek Pool / Payouts. Each part sits behind its own flag. */
export default function EarnTab() {
  const bounties = useFlag('bounties');
  const pool = useFlag('peek_pool');
  const params = useLocalSearchParams<{ tab?: string; group?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const board = useBountiesBoard({ enabled: bounties });
  const [tab, setTab] = useState<Tab>(bounties ? 'bounties' : 'pool');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const want = params.tab as Tab | undefined;
    if (want === 'pool' || want === 'payouts' || want === 'bounties') setTab(want);
  }, [params.tab]);

  useEffect(() => {
    if (!bounties && tab === 'bounties') setTab('pool');
    if (!pool && tab === 'pool') setTab('bounties');
  }, [bounties, pool, tab]);

  if (!bounties && !pool) return <Redirect href="/(tabs)/chats" />;

  const tabs: { key: Tab; label: string; color: string; ink: string }[] = [
    ...(bounties ? [{ key: 'bounties' as const, label: 'Bounties', color: htg.bounty, ink: '#111111' }] : []),
    ...(pool ? [{ key: 'pool' as const, label: 'Peek Pool', color: htg.pool, ink: '#FFFFFF' }] : []),
    { key: 'payouts', label: 'Payouts', color: htg.verified, ink: '#111111' },
  ];

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: BOUNTIES_KEY }),
      queryClient.invalidateQueries({ queryKey: PEEK_POOL_KEY }),
    ]);
    setRefreshing(false);
  };

  const myActive = board.data?.my_active ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: '#0E100F' }}>
      <View
        style={{
          backgroundColor: '#000000',
          paddingTop: insets.top + 4,
          paddingHorizontal: 16,
          paddingBottom: 14,
          gap: 12,
          borderBottomWidth: 1,
          borderBottomColor: 'rgba(232,236,231,0.1)',
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: htg.yours,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Glyph source={glyphs.coin} size={22} color="#111111" />
            </View>
            <Txt font="mono" size={28} weight={500} tracking={-1.4} color="#FFFFFF">
              Earn cash
            </Txt>
          </View>
          {tab === 'bounties' ? (
            <Pressable
              onPress={() => router.push('/bounties/mine')}
              accessibilityRole="button"
              style={({ pressed }) => ({
                height: 32,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: '#171A18',
                justifyContent: 'center',
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Txt size={12} weight={700} color="#FFFFFF">
                {myActive ? `My bounties \u00B7 ${myActive}` : 'My bounties'}
              </Txt>
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {tabs.map((t) => (
            <Pill
              key={t.key}
              label={t.label}
              active={tab === t.key}
              color={t.color}
              ink={t.ink}
              onPress={() => setTab(t.key)}
            />
          ))}
        </View>
      </View>

      {tab === 'bounties' ? (
        <Board inTab embedded />
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: layout.tabBarBottom + layout.tabBarHeight + 40 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={MUTED} />
          }
        >
          {tab === 'pool' ? (
            <PoolPane initialGroup={params.group ?? null} />
          ) : (
            <PayoutsPane showPool={pool} />
          )}
        </ScrollView>
      )}
    </View>
  );
}
