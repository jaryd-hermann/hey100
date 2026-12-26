import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type Tab = 'bounties' | 'pool' | 'payouts';

/** [E1] Earn: Bounties (default) / Peek Pool / Payouts. Each part sits behind its own flag. */
export default function EarnTab() {
  const { isDark } = useTheme();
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
    ...(bounties
      ? [
          {
            key: 'bounties' as const,
            label: 'Bounties',
            color: tc(htg.bounty, 'fg'),
            ink: isDark ? '#111111' : '#FFFFFF',
          },
        ]
      : []),
    ...(pool
      ? [
          {
            key: 'pool' as const,
            label: 'Peek Pool',
            color: tc(htg.pool, 'fg'),
            ink: '#FFFFFF',
          },
        ]
      : []),
    {
      key: 'payouts',
      label: 'Payouts',
      color: tc(htg.verified, 'fg'),
      ink: isDark ? '#111111' : '#FFFFFF',
    },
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
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <View
        style={{ paddingTop: insets.top + 6, paddingHorizontal: 16, paddingBottom: 4, gap: 11 }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 36,
          }}
        >
          <Txt
            font="logo"
            size={22}
            color={tc('#FFFFFF', 'fg')}
            style={{ lineHeight: 22 }}
            accessibilityRole="header"
          >
            Earn
          </Txt>
          {tab === 'bounties' ? (
            <Pressable
              onPress={() => router.push('/bounties/mine')}
              accessibilityRole="button"
              style={({ pressed }) => ({
                height: 32,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: tc('#171A18', 'bg'),
                justifyContent: 'center',
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Txt size={12} weight={700} color={tc('#FFFFFF', 'fg')}>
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
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={tc(MUTED, 'fg')}
            />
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
