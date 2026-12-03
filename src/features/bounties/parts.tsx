import React from 'react';
import { Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { BackHeader } from '@/features/profile/Rows';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';

import {
  daysLeft,
  formatMoney,
  planName,
  shortDate,
  voidReasonText,
  type BountyFounder,
  type BountyPerson,
} from './api';

export const MUTED = '#8E968F';
export const CARD = '#171A18';
export const CARD_LINE = 'rgba(232,236,231,0.1)';
const TRACK_IDLE = '#2E332F';
const TRACK_VOID = '#4A2A2A';
const VOID = '#FF6B61';

/** Every bounty route renders nothing but a way back while the `bounties` flag is off. */
export function BountyGate({ children }: { children: React.ReactNode }) {
  const on = useFlag('bounties');
  if (on) return children;
  return (
    <View style={{ flex: 1, backgroundColor: '#0E100F' }}>
      <BackHeader />
    </View>
  );
}

/** Band pill: yellow when it's your band, black with a white stroke otherwise. */
export function BandChip({ label, mine }: { label: string | null; mine?: boolean }) {
  if (!label) return null;
  return (
    <View
      style={{
        height: 26,
        paddingHorizontal: 9,
        borderRadius: 8,
        justifyContent: 'center',
        backgroundColor: mine ? htg.yours : htg.above,
        borderWidth: mine ? 0 : 1.5,
        borderColor: 'rgba(255,255,255,0.7)',
      }}
    >
      <Txt font="mono" size={12} weight={700} color={mine ? htg.yoursInk : '#FFFFFF'}>
        {label}
      </Txt>
    </View>
  );
}

/** Segmented bar: `filled` cyan segments of `total`, with an optional colour for the last filled one. */
export function SegmentBar({
  total,
  filled,
  color = htg.bounty,
  lastColor,
  idle = TRACK_IDLE,
}: {
  total: number;
  filled: number;
  color?: string;
  lastColor?: string;
  idle?: string;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 5,
            borderRadius: 3,
            backgroundColor:
              i < filled ? (i === filled - 1 && lastColor ? lastColor : color) : idle,
          }}
        />
      ))}
    </View>
  );
}

/** Cyan pill with the ink outline and drop shadow from the bounty designs. */
export function BountyButton({
  label,
  hint,
  onPress,
  disabled,
  dark,
}: {
  label: string;
  hint?: string | null;
  onPress: () => void;
  disabled?: boolean;
  dark?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => ({
        height: 56,
        borderRadius: 28,
        backgroundColor: dark ? '#111111' : htg.bounty,
        borderWidth: dark ? 0 : 2,
        borderColor: '#111111',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        opacity: disabled ? 0.45 : 1,
        shadowColor: '#000000',
        shadowOpacity: dark ? 0 : 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: pressed ? 1 : 4 },
        transform: [{ translateY: pressed && !dark ? 3 : 0 }],
      })}
    >
      <Txt size={16} weight={700} color={dark ? '#FFFFFF' : htg.bountyInk}>
        {label}
      </Txt>
      {hint ? (
        <Txt
          font="mono"
          size={13}
          weight={600}
          color={dark ? '#FFFFFF' : htg.bountyInk}
          style={{ opacity: 0.75 }}
        >
          {hint}
        </Txt>
      ) : null}
    </Pressable>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Txt font="mono" size={10.5} weight={600} tracking={1} color={MUTED}>
      {children}
    </Txt>
  );
}

/** Avatar, first name, product and band. Never exact MRR. */
export function PersonRow({
  person,
  myBand,
  size = 32,
}: {
  person: BountyPerson;
  myBand?: string | null;
  size?: number;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Avatar name={person.name} path={person.avatar_path} seed={person.id} size={size} />
      <View style={{ flex: 1 }}>
        <Txt size={14} weight={600} numberOfLines={1}>
          {person.name?.split(' ')[0] || 'Founder'}
        </Txt>
        {person.product_name ? (
          <Txt size={12} color={MUTED} numberOfLines={1}>
            {person.product_name}
          </Txt>
        ) : null}
      </View>
      <BandChip label={person.band_label} mine={!!myBand && person.band_label === myBand} />
    </View>
  );
}

/**
 * [B3] Where a founder you brought in is: reserved → answers → payable → paid, or void.
 * One segment for the reserved slot, one per answer, one for the renewal, one for the payout.
 */
export function trackerState(f: BountyFounder, now = Date.now()) {
  const need = Math.max(1, f.answers_needed);
  const total = need + 3;
  const amount = formatMoney(f.amount_cents);
  const plan = f.plan ? `${planName(f.plan)} \u00B7 ` : '';
  switch (f.status) {
    case 'code_used':
      return {
        total,
        filled: 0,
        label: !f.verified
          ? 'Code used \u00B7 needs verified revenue'
          : !f.subscribed
            ? 'Verified \u00B7 needs a paid plan'
            : 'Joined \u00B7 not a match for this bounty',
        labelColor: MUTED,
        right: `Since ${shortDate(f.since)}`,
      };
    case 'reserved':
      return {
        total,
        filled: 1 + Math.min(f.answers, need),
        label: `Answer ${Math.min(f.answers + 1, need)} of ${need}`,
        labelColor: htg.bounty,
        right: f.answer_deadline
          ? `Slot reserved \u00B7 ${daysLeft(f.answer_deadline, now)}d`
          : 'Slot reserved',
      };
    case 'qualified':
      return {
        total,
        filled: 1 + need,
        label: f.review ? 'Qualified \u00B7 in review' : 'Waiting on renewal',
        labelColor: htg.bounty,
        right: f.renews_at ? `Renews ${shortDate(f.renews_at)}` : `${plan}${amount}`,
      };
    case 'payable':
      return {
        total,
        filled: 2 + need,
        label: f.review ? `Payable \u00B7 in review` : `Payable \u00B7 ${amount}`,
        labelColor: htg.bounty,
        right: `${plan}${amount}`,
      };
    case 'paid':
      return {
        total,
        filled: total,
        lastColor: htg.verified,
        label: `Paid \u00B7 ${amount}`,
        labelColor: htg.verified,
        right: shortDate(f.paid_at),
      };
    case 'void':
      return {
        total,
        filled: total,
        color: TRACK_VOID,
        label: 'Void',
        labelColor: VOID,
        right: voidReasonText(f.void_reason),
      };
  }
}

export function FounderCard({
  founder,
  myBand,
}: {
  founder: BountyFounder;
  myBand?: string | null;
}) {
  const t = trackerState(founder);
  return (
    <View
      style={{
        padding: 12,
        borderRadius: 16,
        backgroundColor: CARD,
        borderWidth: 1,
        borderColor: CARD_LINE,
        gap: 9,
      }}
    >
      <PersonRow person={founder} myBand={myBand} />
      <SegmentBar total={t.total} filled={t.filled} color={t.color} lastColor={t.lastColor} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Txt
          size={12}
          weight={700}
          color={t.labelColor}
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {t.label}
        </Txt>
        <Txt size={12} color={MUTED} numberOfLines={1}>
          {t.right}
        </Txt>
      </View>
    </View>
  );
}
