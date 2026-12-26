import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import {
  formatMoney,
  shortDate,
  useMyBounties,
  useSetBountyVisibility,
  type MyBounty,
} from '@/features/bounties/api';
import {
  BandChip,
  BountyButton,
  BountyGate,
  CARD_LINE,
  FounderCard,
  MUTED,
  SectionLabel,
} from '@/features/bounties/parts';
import { useBandLabel } from '@/features/onboarding/useReference';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

export default function MyBountiesRoute() {
  return (
    <BountyGate>
      <MyBounties />
    </BountyGate>
  );
}

/** [B3] Bounties you've accepted, each with the founders it's tracking. Push target `/bounties/mine`. */
function MyBounties() {
  useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const mine = useMyBounties();
  const myBand = useBandLabel(useMe().data?.band_id);
  const rows = mine.data ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/bounties'))}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ paddingVertical: 4, width: 44 }}
        >
          <Ionicons name="chevron-back" size={26} color={tc('#E8ECE7', 'fg')} />
        </Pressable>
        <Pressable
          onPress={() => router.push('/bounties/earnings')}
          accessibilityRole="button"
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            height: 32,
            paddingHorizontal: 12,
            borderRadius: 16,
            backgroundColor: tc('#171A18', 'bg'),
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Glyph source={glyphs.coin} size={16} color={tc(htg.bounty, 'fg')} />
          <Txt size={12.5} weight={700}>
            Earnings
          </Txt>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingTop: 12,
          gap: 12,
          paddingBottom: insets.bottom + 30,
        }}
        refreshControl={
          <RefreshControl
            refreshing={mine.isRefetching}
            onRefresh={() => void mine.refetch()}
            tintColor={tc(MUTED, 'fg')}
          />
        }
      >
        <Txt font="mono" size={28} weight={500} tracking={-1.4}>
          My bounties
        </Txt>
        {mine.isLoading ? (
          <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />
        ) : !rows.length ? (
          <View style={{ gap: 14, paddingTop: 8 }}>
            <Txt size={14.5} color={tc(MUTED, 'fg')} lh={1.45}>
              Accept a bounty and every founder who joins with your code shows up here, step by
              step, until it&rsquo;s paid.
            </Txt>
            <BountyButton label="See bounties" onPress={() => router.replace('/bounties')} />
          </View>
        ) : (
          rows.map((row) => <AcceptBlock key={row.bounty_id} row={row} myBand={myBand} />)
        )}
      </ScrollView>
    </View>
  );
}

function AcceptBlock({ row, myBand }: { row: MyBounty; myBand: string | null }) {
  useTheme();
  const router = useRouter();
  const toast = useToast();
  const visibility = useSetBountyVisibility();
  const live = row.status === 'live' && new Date(row.ends_at).getTime() > Date.now();

  const setShow = (show: boolean) =>
    visibility.mutate(
      { bountyId: row.bounty_id, show },
      { onError: () => toast('Could not update. Try again.') },
    );

  return (
    <View style={{ gap: 10 }}>
      <Pressable
        onPress={() =>
          live ? router.push({ pathname: '/bounties/[id]', params: { id: row.bounty_id } }) : null
        }
        disabled={!live}
        accessibilityRole={live ? 'button' : undefined}
        style={{
          paddingVertical: 12,
          paddingHorizontal: 14,
          borderRadius: 16,
          borderWidth: 1.5,
          borderColor: live ? tc(htg.bounty, 'line') : tc(CARD_LINE, 'line'),
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <BandChip label={row.band_label} mine={row.band_label === myBand} />
          <Txt size={13} weight={600} color={tc('#C9CEC8', 'fg')}>
            {row.category_label}
          </Txt>
          <Txt
            font="mono"
            size={18}
            weight={600}
            color={tc(htg.verified, 'fg')}
            style={{ marginLeft: 'auto' }}
          >
            {formatMoney(row.price_cents)}
          </Txt>
        </View>
        <Txt size={12} color={tc(MUTED, 'fg')}>
          Accepted {shortDate(row.accepted_at)} ·{' '}
          {live
            ? `${row.slots_left} of ${row.slots} left · ends ${shortDate(row.ends_at)}`
            : `closed ${shortDate(row.ends_at)}`}
        </Txt>
        {live ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: tc(CARD_LINE, 'line'),
            }}
          >
            <View style={{ flex: 1 }}>
              <Txt size={13.5} weight={600}>
                Show me on &ldquo;Who&rsquo;s on this&rdquo;
              </Txt>
              <Txt size={12} color={tc(MUTED, 'fg')}>
                Name, product and band only
              </Txt>
            </View>
            <Switch
              value={row.show_on_board}
              onValueChange={setShow}
              trackColor={{ true: tc(htg.bounty, 'bg') }}
              ios_backgroundColor={tc('#232825', 'bg')}
              accessibilityLabel="Show me on Who's on this"
            />
          </View>
        ) : null}
      </Pressable>

      <SectionLabel>FOUNDERS YOU BROUGHT IN · {row.founders.length}</SectionLabel>
      {row.founders.length ? (
        row.founders.map((f) => <FounderCard key={f.id} founder={f} myBand={myBand} />)
      ) : (
        <Txt size={13.5} color={tc(MUTED, 'fg')} lh={1.4}>
          Nobody yet. Founders count once they use your code after you accepted.
        </Txt>
      )}
    </View>
  );
}
