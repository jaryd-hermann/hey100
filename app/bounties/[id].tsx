import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { AcceptSheet } from '@/features/bounties/AcceptSheet';
import {
  BOUNTY_TERMS_URL,
  blockerText,
  formatMoney,
  formatMultiplier,
  planMultipliers,
  shortDate,
  useBountiesBoard,
  type AcceptResult,
  type BountiesBoard,
  type BountyItem,
} from '@/features/bounties/api';
import {
  BandChip,
  BountyButton,
  BountyGate,
  CARD_LINE,
  MUTED,
  PersonRow,
  SectionLabel,
  SegmentBar,
} from '@/features/bounties/parts';
import { copyInvite, shareInvite } from '@/features/invites/api';
import { useBandLabel } from '@/features/onboarding/useReference';
import { inviteLink } from '@/lib/links';
import { openLink } from '@/lib/openLink';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** More slots than this draw as a proportional bar instead of one segment each. */
const MAX_SEGMENTS = 20;

export default function BountyRoute() {
  return (
    <BountyGate>
      <BountyDetail />
    </BountyGate>
  );
}

/** [B2] One bounty: how it counts, who's on it, your link, and accept. */
function BountyDetail() {
  useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const board = useBountiesBoard();
  const me = useMe().data;
  const myBand = useBandLabel(me?.band_id);
  const b = board.data;
  const item = b?.items.find((i) => i.id === id);

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      {board.isLoading ? (
        <>
          <DarkBack />
          <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 40 }} />
        </>
      ) : !b || !item || !b.enabled ? (
        <>
          <DarkBack />
          <Txt size={15} color={tc(MUTED, 'fg')} center lh={1.45} style={{ padding: 30 }}>
            {!b?.enabled ? 'Bounties are paused right now.' : 'This bounty has closed.'}
          </Txt>
        </>
      ) : (
        <Detail item={item} board={b} myBand={myBand} meBand={me?.band_id ?? null} />
      )}
      {board.isLoading || (item && b?.enabled) ? null : (
        <View style={{ position: 'absolute', bottom: insets.bottom + 20, left: 16, right: 16 }}>
          <BountyButton label="All bounties" dark onPress={() => router.replace('/bounties')} />
        </View>
      )}
    </View>
  );
}

function DarkBack() {
  useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 4, paddingHorizontal: 14 }}>
      <Pressable
        onPress={() => router.back()}
        hitSlop={10}
        accessibilityLabel="Back"
        style={{ paddingVertical: 4, width: 44 }}
      >
        <Ionicons name="chevron-back" size={26} color={tc('#FFFFFF', 'fg')} />
      </Pressable>
    </View>
  );
}

function Detail({
  item,
  board,
  myBand,
  meBand,
}: {
  item: BountyItem;
  board: BountiesBoard;
  myBand: string | null;
  meBand: string | null;
}) {
  useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [accepting, setAccepting] = useState(false);
  const openThread = useRef<string | null>(null);

  const taken = item.slots - item.slots_left;
  const segments = Math.min(item.slots, MAX_SEGMENTS);
  const filled = Math.round((taken / Math.max(1, item.slots)) * segments);
  const what = item.category_label ?? 'Any category';
  const plans = planMultipliers(board.multipliers);
  const planAmounts = plans
    .map((p) => `${p.name} ${formatMoney(Math.round(item.reward_cents * p.x))}`)
    .join(' \u00B7 ');
  const code = board.code;

  const onAccepted = (result: AcceptResult) => {
    openThread.current = result.thread_id;
    setAccepting(false);
    if (!result.thread_id) toast('You\u2019re on this bounty. Your link is below.');
  };

  return (
    <>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 140 }}>
        <View
          style={{
            backgroundColor: tc('#000000', 'bg'),
            paddingTop: insets.top + 4,
            paddingHorizontal: 18,
            paddingBottom: 18,
            gap: 10,
            borderBottomWidth: 1.5,
            borderBottomColor: tc('rgba(255,255,255,0.12)', 'line'),
          }}
        >
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityLabel="Back"
            style={{ paddingVertical: 4, width: 44 }}
          >
            <Ionicons name="chevron-back" size={26} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <BandChip label={item.band_label} mine={item.band_id === meBand} />
            <Txt size={14} weight={600} color={tc('#FFFFFF', 'fg')}>
              {what}
            </Txt>
          </View>
          <Txt size={15} weight={600} color={tc('#FFFFFF', 'fg')}>
            Refer a {item.band_label} founder, in {item.category_label ?? 'any category'}
          </Txt>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
            <Txt font="mono" size={46} weight={600} tracking={-2.3} color={tc(htg.verified, 'fg')}>
              {formatMoney(item.reward_cents)}
            </Txt>
            <Txt size={15} weight={600} color={tc(htg.verified, 'fg')}>
              cash paid to you
            </Txt>
          </View>
          <Txt size={14} weight={500} color={tc('#C9CEC8', 'fg')}>
            per verified founder on Pro · {item.slots_left} of {item.slots} left · ends{' '}
            {shortDate(item.ends_at)}
          </Txt>
          <SegmentBar total={segments} filled={filled} />
        </View>

        <View style={{ paddingHorizontal: 18, paddingTop: 16, gap: 14 }}>
          {item.accepted && code ? <LinkCard code={code} /> : null}

          <SectionLabel>HOW IT COUNTS</SectionLabel>
          <Step
            n={1}
            title="They use your code"
            body={`${code ? inviteLink(code).replace(/^https?:\/\//, '') : 'Your invite link'}, after you accept`}
          />
          <Step
            n={2}
            title={`Verified ${item.band_label}${item.category_label ? `, ${item.category_label}` : ''}`}
            body={'Stripe or RevenueCat. Pre-revenue doesn\u2019t count.'}
          />
          <Step
            n={3}
            title="Join on any paid plan"
            body={
              plans.length
                ? `You get ${planAmounts} (${plans.map((p) => formatMultiplier(p.x)).join(' / ')}). Reserves your slot.`
                : 'Any paid plan reserves your slot.'
            }
          />
          <Step
            n={4}
            title="Answer 2 daily questions"
            body="On two different days, within 30 days"
          />
          <Step n={5} title="First full-price renewal" body="Then it moves to your earnings" />

          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: 4,
            }}
          >
            <SectionLabel>WHO&rsquo;S ON THIS · {item.hunters.length}</SectionLabel>
            <Txt size={12} color={tc(MUTED, 'fg')}>
              Not exclusive
            </Txt>
          </View>
          {item.hunters.length ? (
            item.hunters.map((h) => <PersonRow key={h.id} person={h} myBand={myBand} />)
          ) : (
            <Txt size={13.5} color={tc(MUTED, 'fg')}>
              Nobody yet. Founders who accept can choose to show here.
            </Txt>
          )}
        </View>
      </ScrollView>

      <View
        style={{
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: insets.bottom + 14,
          gap: 8,
          backgroundColor: tc('#0E100F', 'bg'),
          paddingTop: 8,
        }}
      >
        {item.accepted ? (
          <BountyButton
            label={'You\u2019re on this \u00B7 My bounties'}
            onPress={() => router.push('/bounties/mine')}
          />
        ) : board.blocker ? (
          <Blocked text={blockerText(board.blocker, board.my_active)} />
        ) : item.slots_left <= 0 ? (
          <Blocked text="Every slot on this bounty is taken." />
        ) : (
          <BountyButton label="Accept bounty" onPress={() => setAccepting(true)} />
        )}
        <Txt
          size={13.5}
          weight={600}
          color={tc('#C9CEC8', 'fg')}
          center
          accessibilityRole="link"
          onPress={() => void openLink(BOUNTY_TERMS_URL)}
          style={{ padding: 4 }}
        >
          Bounty terms
        </Txt>
      </View>

      <AcceptSheet
        item={item}
        board={board}
        visible={accepting}
        onClose={() => setAccepting(false)}
        onAccepted={onAccepted}
        onClosed={() => {
          const thread = openThread.current;
          openThread.current = null;
          if (thread) router.push({ pathname: '/dm/[id]', params: { id: thread } });
        }}
      />
    </>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start' }}>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          backgroundColor: tc('#232825', 'bg'),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Txt font="mono" size={12} weight={700}>
          {n}
        </Txt>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Txt size={14} weight={600}>
          {title}
        </Txt>
        <Txt size={12.5} color={tc(MUTED, 'fg')} lh={1.35}>
          {body}
        </Txt>
      </View>
    </View>
  );
}

/** Your invite link, as in Jaryd's DM ([B2b]). */
function LinkCard({ code }: { code: string }) {
  useTheme();
  const toast = useToast();
  return (
    <View
      style={{
        padding: 12,
        borderRadius: 16,
        backgroundColor: tc(htg.bounty, 'bg'),
        borderWidth: 2,
        borderColor: tc('#111111', 'line'),
        gap: 8,
      }}
    >
      <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc('#0E3A3A', 'fg')}>
        YOUR LINK
      </Txt>
      <Txt font="mono" size={16} weight={600} color={tc(htg.bountyInk, 'fg')} selectable>
        {inviteLink(code).replace(/^https?:\/\//, '')}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Pressable
          onPress={() => void shareInvite(code)}
          accessibilityRole="button"
          style={({ pressed }) => ({
            flex: 1,
            height: 36,
            borderRadius: 18,
            backgroundColor: tc('#111111', 'bg'),
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Txt size={13} weight={700} color={tc('#FFFFFF', 'fg')}>
            Share link
          </Txt>
        </Pressable>
        <Pressable
          onPress={() => {
            void copyInvite(code, 'link');
            toast('Link copied');
          }}
          accessibilityRole="button"
          style={({ pressed }) => ({
            height: 36,
            paddingHorizontal: 14,
            borderRadius: 18,
            backgroundColor: tc('#FFFFFF', 'bg'),
            borderWidth: 2,
            borderColor: tc('#111111', 'line'),
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Txt size={13} weight={700} color={tc(htg.bountyInk, 'fg')}>
            Copy
          </Txt>
        </Pressable>
      </View>
    </View>
  );
}

function Blocked({ text }: { text: string }) {
  useTheme();
  return (
    <View
      style={{
        padding: 14,
        borderRadius: 18,
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: tc(CARD_LINE, 'line'),
        backgroundColor: tc('#121412', 'bg'),
      }}
    >
      <Txt size={14} weight={600} lh={1.4} center>
        {text}
      </Txt>
    </View>
  );
}
