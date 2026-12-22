import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import {
  EARNINGS_URL,
  formatMoney,
  payoutDate,
  shortDate,
  useMyEarnings,
  voidReasonText,
  type EarningsEntry,
} from '@/features/bounties/api';
import { BountyGate, MUTED, SectionLabel } from '@/features/bounties/parts';
import { BackHeader } from '@/features/profile/Rows';
import { openLink } from '@/lib/openLink';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';

export default function EarningsRoute() {
  return (
    <BountyGate>
      <Earnings />
    </BountyGate>
  );
}

/**
 * [B4] Read-only earnings. Payouts are set up and sent on htg.chat; nothing here can be
 * spent in the app, so it's never called a balance.
 */
function Earnings() {
  const insets = useSafeAreaInsets();
  const earnings = useMyEarnings();
  const e = earnings.data;

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <BackHeader />
      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingTop: 4,
          gap: 14,
          paddingBottom: insets.bottom + 30,
        }}
        refreshControl={
          <RefreshControl
            refreshing={earnings.isRefetching}
            onRefresh={() => void earnings.refetch()}
            tintColor={tc(MUTED, 'fg')}
          />
        }
      >
        <Txt font="mono" size={28} weight={500} tracking={-1.4}>
          Earnings
        </Txt>
        {!e ? (
          <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />
        ) : (
          <>
            <View
              style={{
                padding: 18,
                borderRadius: 20,
                backgroundColor: tc(htg.bounty, 'bg'),
                borderWidth: 2,
                borderColor: tc('#111111', 'line'),
                shadowColor: '#000000',
                shadowOpacity: 1,
                shadowRadius: 0,
                shadowOffset: { width: 0, height: 4 },
                gap: 12,
              }}
            >
              <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc('#0E3A3A', 'fg')}>
                PAYABLE · NEXT PAYOUT {payoutDate(e.next_payout).toUpperCase()}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Glyph source={glyphs.coin} size={34} color={tc(htg.bountyInk, 'fg')} />
                <Txt
                  font="mono"
                  size={44}
                  weight={600}
                  tracking={-2.2}
                  color={tc(htg.bountyInk, 'fg')}
                >
                  {formatMoney(e.payable_cents)}
                </Txt>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Stat value={formatMoney(e.pending_cents)} label="Pending" />
                <Stat value={formatMoney(e.paid_cents)} label="Paid out" />
              </View>
            </View>

            <Pressable
              onPress={() => void openLink(EARNINGS_URL)}
              accessibilityRole="link"
              style={({ pressed }) => ({
                height: 54,
                borderRadius: 27,
                backgroundColor: tc('#FFFFFF', 'bg'),
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Txt size={16} weight={700} color={tc('#111111', 'fg')}>
                {e.payouts_ready ? 'Manage payouts on htg.chat ↗' : 'Set up payouts on htg.chat ↗'}
              </Txt>
            </Pressable>
            <Txt size={12} lh={1.45} color={tc(MUTED, 'fg')} style={{ marginTop: -4 }}>
              Payouts go to your bank via Stripe, every Monday, from{' '}
              {formatMoney(e.min_payout_cents)}. Earnings can&rsquo;t be spent in the app.
            </Txt>

            <View>
              <SectionLabel>HISTORY</SectionLabel>
              <View style={{ height: 8 }} />
              {e.history.length ? (
                e.history.map((h) => <HistoryRow key={h.id} entry={h} />)
              ) : (
                <Txt size={13.5} color={tc(MUTED, 'fg')} lh={1.4}>
                  Nothing yet. Each founder you bring in shows up here once their slot is reserved.
                </Txt>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View
      style={{
        flex: 1,
        paddingVertical: 9,
        paddingHorizontal: 11,
        borderRadius: 12,
        backgroundColor: tc('rgba(255,255,255,0.4)', 'bg'),
      }}
    >
      <Txt font="mono" size={17} weight={600} color={tc(htg.bountyInk, 'fg')}>
        {value}
      </Txt>
      <Txt size={11.5} color={tc(htg.bountyInk, 'fg')}>
        {label}
      </Txt>
    </View>
  );
}

const STATUS: Record<EarningsEntry['status'], (e: EarningsEntry) => string> = {
  reserved: () => 'Slot reserved',
  qualified: () => 'Qualified · waiting on renewal',
  payable: () => 'Payable · goes out with the next payout',
  paid: (e) => `Paid out · ${shortDate(e.at)}`,
  void: (e) => `Void · ${voidReasonText(e.void_reason).toLowerCase()}`,
};

function HistoryRow({ entry: h }: { entry: EarningsEntry }) {
  const color =
    h.status === 'paid'
      ? tc(htg.verified, 'fg')
      : h.status === 'payable'
        ? tc(htg.bounty, 'fg')
        : h.status === 'void'
          ? tc('#FF6B61', 'fg')
          : tc('#C9CEC8', 'fg');
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 11,
        borderTopWidth: 1,
        borderTopColor: tc('rgba(232,236,231,0.07)', 'line'),
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={14} weight={600} numberOfLines={1}>
          {h.name} · {h.label}
        </Txt>
        <Txt size={12} color={tc(MUTED, 'fg')}>
          {STATUS[h.status](h)}
        </Txt>
      </View>
      <Txt font="mono" size={15} weight={600} color={color}>
        {h.status === 'void' ? '—' : formatMoney(h.amount_cents)}
      </Txt>
    </View>
  );
}
