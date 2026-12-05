import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import React, { useCallback } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import {
  blockerText,
  daysLeft,
  formatMoney,
  multiplierLine,
  useBountiesBoard,
  type BountyItem,
} from '@/features/bounties/api';
import { BandChip, BountyButton, CARD, CARD_LINE, MUTED } from '@/features/bounties/parts';
import { shareInvite } from '@/features/invites/api';
import { htg, layout } from '@/theme/tokens';

/**
 * [B1] Live bounties, highest reward first; tap one for the detail and accept.
 * `embedded`: inside Earn [E1], which owns the header.
 */
export function Board({ inTab = false, embedded = false }: { inTab?: boolean; embedded?: boolean }) {
  const router = useRouter();
  const safe = useSafeAreaInsets();
  // In the tab, the footer has to clear the floating tab bar instead of the home indicator.
  const insets = inTab ? { ...safe, bottom: layout.tabBarBottom + layout.tabBarHeight } : safe;
  const board = useBountiesBoard();
  const myBand = useMe().data?.band_id;
  const b = board.data;

  // Cyan header needs black status bar icons; the tab stays mounted, so reset on blur.
  useFocusEffect(
    useCallback(() => {
      if (embedded) return;
      setStatusBarStyle('dark');
      return () => setStatusBarStyle('light');
    }, [embedded]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#0E100F' }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 150 }}
        refreshControl={
          <RefreshControl
            refreshing={board.isRefetching}
            onRefresh={() => void board.refetch()}
            tintColor={MUTED}
          />
        }
      >
        {embedded ? null : (
        <View
          style={{
            backgroundColor: htg.bounty,
            paddingTop: insets.top + 4,
            paddingHorizontal: 18,
            paddingBottom: 18,
            gap: 8,
          }}
        >
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            {inTab ? (
              <View />
            ) : (
              <Pressable
                onPress={() => router.back()}
                hitSlop={10}
                accessibilityLabel="Back"
                style={{ paddingVertical: 4, paddingRight: 8 }}
              >
                <Ionicons name="chevron-back" size={26} color={htg.bountyInk} />
              </Pressable>
            )}
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <HeaderPill
                label={b?.my_active ? `My bounties \u00B7 ${b.my_active}` : 'My bounties'}
                onPress={() => router.push('/bounties/mine')}
              />
              <HeaderPill label="Earnings" icon onPress={() => router.push('/bounties/earnings')} />
            </View>
          </View>
          <Txt font="mono" size={30} weight={500} tracking={-1.5} color={htg.bountyInk}>
            Bounties
          </Txt>
          <Txt size={14} weight={500} lh={1.4} color={htg.bountyInk}>
            Earn for bringing founders with real revenue into the chat.
          </Txt>
        </View>
        )}

        <View style={{ paddingHorizontal: 14, paddingTop: 14, gap: 10 }}>
          {embedded ? (
            <Txt size={14} weight={500} lh={1.4} color="#C9CEC8" style={{ paddingHorizontal: 2 }}>
              Get paid cash for bringing founders into the chat.
            </Txt>
          ) : null}
          {board.isLoading ? (
            <ActivityIndicator color={MUTED} style={{ marginTop: 30 }} />
          ) : !b?.enabled ? (
            <Notice text="Bounties are paused right now. Anything you've already earned is safe." />
          ) : !b.items.length ? (
            <Notice text="No live bounties right now. New ones show up here and in Chats." />
          ) : (
            b.items.map((item) => (
              <BountyCard
                key={item.id}
                item={item}
                mine={item.band_id === myBand}
                onPress={() => router.push({ pathname: '/bounties/[id]', params: { id: item.id } })}
              />
            ))
          )}
        </View>
      </ScrollView>

      {b?.enabled && b.items.length ? (
        <LinearGradient
          colors={['rgba(14,16,15,0)', '#0E100F', '#0E100F']}
          locations={[0, 0.38, 1]}
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            paddingTop: 30,
            paddingHorizontal: 16,
            paddingBottom: insets.bottom + 14,
            gap: 8,
          }}
        >
          <Txt size={12} color={MUTED} center lh={1.4}>
            {b.blocker ? blockerText(b.blocker, b.my_active) : multiplierLine(b.multipliers)}
          </Txt>
          {b.code ? (
            <BountyButton
              label="Grab my code"
              hint={b.code}
              onPress={() => void shareInvite(b.code)}
            />
          ) : null}
        </LinearGradient>
      ) : null}
    </View>
  );
}

function HeaderPill({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 32,
        paddingLeft: icon ? 8 : 12,
        paddingRight: 12,
        borderRadius: 16,
        backgroundColor: '#111111',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Glyph source={glyphs.coin} size={18} color={htg.bounty} /> : null}
      <Txt size={12} weight={700} color="#FFFFFF">
        {label}
      </Txt>
    </Pressable>
  );
}

function BountyCard({
  item,
  mine,
  onPress,
}: {
  item: BountyItem;
  mine: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.band_label} ${item.category_label ?? 'any category'} bounty, ${formatMoney(item.reward_cents)}`}
      style={({ pressed }) => ({
        padding: 14,
        borderRadius: 18,
        backgroundColor: pressed ? '#1C201E' : CARD,
        borderWidth: item.accepted ? 1.5 : 1,
        borderColor: item.accepted ? htg.bounty : CARD_LINE,
        gap: 10,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            rowGap: 4,
          }}
        >
          <Txt size={15} weight={500}>
            A founder in the{' '}
          </Txt>
          <View style={{ marginRight: 4 }}>
            <BandChip label={item.band_label} mine={mine} />
          </View>
          <Txt size={15} weight={500}>
            band, building{' '}
          </Txt>
          <Txt size={15} weight={700}>
            {item.category_label ?? 'anything'}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Txt font="mono" size={9.5} weight={600} tracking={1} color={MUTED}>
            YOU GET
          </Txt>
          <Txt font="mono" size={22} weight={600} tracking={-0.9} color={htg.verified}>
            {formatMoney(item.reward_cents)}
          </Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {item.hunters.length ? (
          <AvatarStack people={item.hunters.slice(0, 3)} size={22} ring={CARD} />
        ) : null}
        <Txt size={12.5} color={MUTED} style={{ flex: 1 }}>
          {item.accepted ? 'You\u2019re on this \u00B7 ' : ''}
          {item.slots_left} of {item.slots} left
        </Txt>
        <Txt size={12.5} color={MUTED}>
          {daysLeft(item.ends_at)}d
        </Txt>
      </View>
    </Pressable>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <View
      style={{
        padding: 18,
        borderRadius: 18,
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: CARD_LINE,
      }}
    >
      <Txt size={14.5} color={MUTED} lh={1.45} center>
        {text}
      </Txt>
    </View>
  );
}
