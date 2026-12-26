import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { formatMoney } from '@/features/bounties/api';
import { exactMoney, monthName, useGroupRecap, weekRange } from '@/features/peekPool/api';
import { useFlag } from '@/lib/flags';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** [WR2] Your week in the group, with "You could have earnt" for members not on Pro or Ultimate. */
export default function RecapScreen() {
  useTheme();
  const { recapId } = useLocalSearchParams<{ id: string; recapId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const on = useFlag('peek_pool');
  const recap = useGroupRecap(String(recapId));
  const r = recap.data;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/chats'));

  const paid = r?.me.plan === 'pro' || r?.me.plan === 'ultimate';
  const s = r?.stats;

  return (
    <View style={{ flex: 1, backgroundColor: tc(htg.recap, 'bg') }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 10,
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + 20,
          gap: 14,
          flexGrow: 1,
        }}
      >
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Pressable onPress={close} hitSlop={12} accessibilityLabel="Close">
            <Ionicons name="close" size={26} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
          {s ? (
            <Txt size={13} weight={600} color={tc(htg.recapSoft, 'fg')}>
              {weekRange(s.week_start, s.week_end)}
            </Txt>
          ) : null}
        </View>

        {!r || !s || !on ? (
          recap.isError || !on ? (
            <Txt size={14} color={tc(htg.recapSoft, 'fg')} center style={{ marginTop: 40 }}>
              This recap isn&rsquo;t available.
            </Txt>
          ) : (
            <ActivityIndicator color={tc('#FFFFFF', 'fg')} style={{ marginTop: 40 }} />
          )
        ) : (
          <>
            <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc(htg.verified, 'fg')}>
              WEEKLY RECAP
            </Txt>
            <Txt
              font="mono"
              size={28}
              weight={500}
              lh={1.1}
              tracking={-1.4}
              color={tc('#FFFFFF', 'fg')}
              style={{ marginTop: -6 }}
            >
              Your week in {r.label}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Stat
                label="NEW MEMBERS"
                value={`+${s.new_members}`}
                sub={`${s.members} founders now`}
              />
              <Stat
                label="COMBINED XP"
                value={formatMoney(Math.round(s.xp_cents / 100) * 100)}
                sub={
                  s.xp_change_pct != null
                    ? `${s.xp_change_pct >= 0 ? '+' : ''}${s.xp_change_pct}% this week`
                    : 'Verified MRR'
                }
              />
              <Stat
                label="PEEKS IN"
                value={String(s.peeks)}
                sub={`${s.eavesdroppers} ${s.eavesdroppers === 1 ? 'eavesdropper' : 'eavesdroppers'}`}
                eye
              />
              <Stat
                label="GROUP EARNINGS"
                value={formatMoney(s.pool_cents)}
                sub={`Peek Pool · ${monthName(s.pool_month)}`}
              />
            </View>

            {paid ? (
              <WhiteCard
                label={r.me.eligible ? 'YOU EARNED THIS WEEK' : 'YOUR ANSWERS THIS WEEK'}
                amount={exactMoney(r.me.eligible ? r.me.earned_cents : r.me.could_cents)}
                color={r.me.eligible ? tc('#0B8A0B', 'fg') : tc(htg.eavesdrop, 'fg')}
                body={
                  r.me.reads
                    ? `Your ${r.me.answers_peeked} ${r.me.answers_peeked === 1 ? 'answer was' : 'answers were'} peeked ${r.me.reads} ${r.me.reads === 1 ? 'time' : 'times'} this week.${
                        r.me.eligible ? '' : ' Finish your eligibility to start earning from them.'
                      }`
                    : 'No peeks on your answers this week. Answer today\u2019s question to get in the next one.'
                }
              />
            ) : (
              <WhiteCard
                label="YOU COULD HAVE EARNT"
                amount={exactMoney(r.me.could_cents)}
                color={tc(htg.eavesdrop, 'fg')}
                body={`Your ${r.me.answers_peeked} ${r.me.answers_peeked === 1 ? 'answer was' : 'answers were'} peeked ${r.me.reads} ${r.me.reads === 1 ? 'time' : 'times'} this week. Pro and Ultimate members get a share of the Peek Pool.`}
              />
            )}

            <View style={{ flex: 1 }} />
            {paid ? (
              <Pressable
                onPress={() =>
                  router.dismissTo({
                    pathname: '/(tabs)/earn',
                    params: { tab: 'pool', group: r.group_id },
                  })
                }
                accessibilityRole="button"
                style={({ pressed }) => ({
                  height: 56,
                  borderRadius: 28,
                  backgroundColor: tc(htg.verified, 'bg'),
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <Txt size={16} weight={700} color={tc(htg.recap, 'fg')}>
                  Open Peek Pool
                </Txt>
              </Pressable>
            ) : (
              <View style={{ gap: 6 }}>
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'pro' } })
                  }
                  accessibilityRole="button"
                  style={({ pressed }) => ({
                    height: 56,
                    borderRadius: 28,
                    backgroundColor: tc(htg.verified, 'bg'),
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.85 : 1,
                  })}
                >
                  <Txt size={16} weight={700} color={tc(htg.recap, 'fg')}>
                    Upgrade to Pro
                  </Txt>
                </Pressable>
                <Pressable onPress={close} style={{ padding: 8, alignItems: 'center' }}>
                  <Txt size={14} weight={600} color={tc(htg.recapSoft, 'fg')}>
                    Not now
                  </Txt>
                </Pressable>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Stat({
  label,
  value,
  sub,
  eye,
}: {
  label: string;
  value: string;
  sub: string;
  eye?: boolean;
}) {
  useTheme();
  return (
    <View
      style={{
        width: '48.5%',
        padding: 12,
        borderRadius: 16,
        backgroundColor: tc('rgba(255,255,255,0.1)', 'bg'),
        borderWidth: 1,
        borderColor: tc('rgba(255,255,255,0.18)', 'line'),
        gap: 6,
      }}
    >
      <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc(htg.recapSoft, 'fg')}>
        {label}
      </Txt>
      <Txt
        font="mono"
        size={24}
        weight={600}
        tracking={-1}
        color={tc(htg.verified, 'fg')}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {eye ? <Glyph source={glyphs.eye} size={11} color={tc(htg.recapSoft, 'fg')} /> : null}
        <Txt size={11.5} color={tc(htg.recapSoft, 'fg')}>
          {sub}
        </Txt>
      </View>
    </View>
  );
}

function WhiteCard({
  label,
  amount,
  color,
  body,
}: {
  label: string;
  amount: string;
  color: string;
  body: string;
}) {
  useTheme();
  return (
    <View
      style={{
        padding: 16,
        borderRadius: 20,
        backgroundColor: tc('#FFFFFF', 'bg'),
        borderWidth: 2,
        borderColor: tc('#111111', 'line'),
        shadowColor: '#000000',
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: 5 },
        gap: 8,
        transform: [{ rotate: '-1deg' }],
      }}
    >
      <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc('#5B625C', 'fg')}>
        {label}
      </Txt>
      <Txt font="mono" size={40} weight={600} tracking={-2} color={color}>
        {amount}
      </Txt>
      <Txt size={13.5} lh={1.45} color={tc('#111111', 'fg')}>
        {body}
      </Txt>
    </View>
  );
}
