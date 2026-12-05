import React, { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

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
import { MUTED, SectionLabel } from '@/features/bounties/parts';
import { openLink } from '@/lib/openLink';
import { htg } from '@/theme/tokens';

import { exactMoney } from './api';

type Filter = 'all' | 'bounty' | 'peek_pool';

/**
 * [E5] Every earning, bounties and Peek Pool together. Read-only: payouts are set up
 * and sent on htg.chat, and nothing here can be spent in the app.
 */
export function PayoutsPane({ showPool }: { showPool: boolean }) {
  const earnings = useMyEarnings();
  const e = earnings.data;
  const [filter, setFilter] = useState<Filter>('all');

  if (!e) {
    return <ActivityIndicator color={MUTED} style={{ marginTop: 30 }} />;
  }

  const bounty = e.bounty_payable_cents ?? e.payable_cents;
  const pool = e.pool_payable_cents ?? 0;
  const rows = e.history.filter((h) => filter === 'all' || (h.source ?? 'bounty') === filter);

  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 12 }}>
      {showPool ? (
        <View
          style={{
            flexDirection: 'row',
            alignSelf: 'flex-start',
            padding: 3,
            borderRadius: 999,
            backgroundColor: '#171A18',
            borderWidth: 1,
            borderColor: 'rgba(232,236,231,0.1)',
          }}
        >
          {(
            [
              ['all', 'All earnings'],
              ['bounty', 'Bounties'],
              ['peek_pool', 'Peek Pool'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === key }}
              style={{
                height: 30,
                paddingHorizontal: 14,
                borderRadius: 15,
                justifyContent: 'center',
                backgroundColor: filter === key ? '#E8ECE7' : 'transparent',
              }}
            >
              <Txt size={13} weight={600} color={filter === key ? '#111111' : MUTED}>
                {label}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View
        style={{
          padding: 16,
          borderRadius: 20,
          backgroundColor: htg.verified,
          borderWidth: 2,
          borderColor: '#111111',
          shadowColor: '#000000',
          shadowOpacity: 1,
          shadowRadius: 0,
          shadowOffset: { width: 0, height: 4 },
          gap: 10,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Txt font="mono" size={10.5} weight={600} tracking={1} color="#0B3A0B">
            PAYABLE · {payoutDate(e.next_payout).toUpperCase()}
          </Txt>
          <Txt
            size={12}
            weight={700}
            color="#111111"
            style={{ textDecorationLine: 'underline' }}
            onPress={() => void openLink(EARNINGS_URL)}
            suppressHighlighting
          >
            Stripe · Mondays ↗
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Glyph source={glyphs.coin} size={32} color="#111111" />
          <Txt font="mono" size={42} weight={600} tracking={-2.1} color="#111111">
            {exactMoney(e.payable_cents)}
          </Txt>
        </View>
        {showPool && e.payable_cents > 0 ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                height: 8,
                borderRadius: 4,
                overflow: 'hidden',
                borderWidth: 1.5,
                borderColor: '#111111',
              }}
            >
              {bounty > 0 ? <View style={{ flex: bounty, backgroundColor: htg.bounty }} /> : null}
              {pool > 0 ? <View style={{ flex: pool, backgroundColor: htg.pool }} /> : null}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt size={12} color="#111111">
                <Txt size={12} weight={700} color="#111111">
                  {formatMoney(bounty)}
                </Txt>{' '}
                bounties
              </Txt>
              <Txt size={12} color="#111111">
                <Txt size={12} weight={700} color="#111111">
                  {formatMoney(pool)}
                </Txt>{' '}
                peek pool
              </Txt>
            </View>
          </>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat value={formatMoney(e.pending_cents)} label="Pending" />
          <Stat value={formatMoney(e.paid_cents)} label="Paid out" />
        </View>
      </View>

      <Pressable
        onPress={() => void openLink(EARNINGS_URL)}
        accessibilityRole="link"
        style={({ pressed }) => ({
          height: 50,
          borderRadius: 25,
          backgroundColor: '#FFFFFF',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Txt size={15} weight={700} color="#111111">
          {e.payouts_ready ? 'Manage payouts on htg.chat ↗' : 'Set up payouts on htg.chat ↗'}
        </Txt>
      </Pressable>
      <Txt size={12} lh={1.45} color={MUTED} style={{ marginTop: -4 }}>
        Payouts go to your bank via Stripe, every Monday, from {formatMoney(e.min_payout_cents)}.
        {showPool ? ' Peek Pool months become payable on the 1st.' : ''} Earnings can&rsquo;t be
        spent in the app.
      </Txt>

      <View>
        <SectionLabel>
          {filter === 'all' ? 'ALL EARNINGS' : filter === 'bounty' ? 'BOUNTIES' : 'PEEK POOL'}
        </SectionLabel>
        <View style={{ height: 6 }} />
        {rows.length ? (
          rows.map((h) => <EarningRow key={h.id} entry={h} showSource={showPool} />)
        ) : (
          <Txt size={13.5} color={MUTED} lh={1.4}>
            {filter === 'peek_pool'
              ? 'Nothing yet. Each month your share of the pool shows up here on the 1st.'
              : 'Nothing yet. Each founder you bring in shows up here once their slot is reserved.'}
          </Txt>
        )}
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View
      style={{
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.45)',
      }}
    >
      <Txt font="mono" size={16} weight={600} color="#111111">
        {value}
      </Txt>
      <Txt size={11.5} color="#111111">
        {label}
      </Txt>
    </View>
  );
}

const STATUS: Record<EarningsEntry['status'], (e: EarningsEntry) => string> = {
  reserved: () => 'slot reserved',
  qualified: () => 'waiting on renewal',
  payable: () => 'payable · next payout',
  paid: (e) => `paid out ${shortDate(e.at)}`,
  void: (e) => voidReasonText(e.void_reason).toLowerCase(),
};

function EarningRow({ entry: h, showSource }: { entry: EarningsEntry; showSource: boolean }) {
  const pool = h.source === 'peek_pool';
  const color =
    h.status === 'paid' || h.status === 'payable'
      ? htg.verified
      : h.status === 'void'
        ? '#FF6B61'
        : '#C9CEC8';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 11,
        borderTopWidth: 1,
        borderTopColor: 'rgba(232,236,231,0.07)',
      }}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Txt size={14} weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>
            {h.name}
          </Txt>
          {showSource ? (
            <View
              style={{
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: 7,
                backgroundColor: pool ? htg.pool : htg.bounty,
              }}
            >
              <Txt font="mono" size={9.5} weight={700} tracking={0.6} color={pool ? '#FFFFFF' : '#111111'}>
                {pool ? 'PEEK POOL' : 'BOUNTY'}
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt size={12} color={MUTED} numberOfLines={1}>
          {pool
            ? [h.label, h.group_label, h.status === 'paid' ? STATUS.paid(h) : null].filter(Boolean).join(' · ')
            : `${h.label} · ${STATUS[h.status](h)}`}
        </Txt>
      </View>
      <Txt font="mono" size={15} weight={600} color={color}>
        {h.status === 'void' ? '—' : pool ? exactMoney(h.amount_cents) : formatMoney(h.amount_cents)}
      </Txt>
    </View>
  );
}
