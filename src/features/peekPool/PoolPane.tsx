import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/Avatar';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { formatMoney, shortDate } from '@/features/bounties/api';
import { MUTED } from '@/features/bounties/parts';
import { htg } from '@/theme/tokens';

import {
  dayMonth,
  explainerSeen,
  exactMoney,
  markExplainerSeen,
  monthName,
  usePeekPool,
  type PeekPool,
} from './api';
import { BandTiles, InkCard, Pill, PoolCard, PoolChart, PoolExplainer } from './parts';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const PLAN_NAME: Record<string, string> = { member: 'Member', pro: 'Pro', ultimate: 'Ultimate' };

/** [E2][E2a] Earn → Peek Pool: the group's pool this month and your eligibility or share. */
export function PoolPane({ initialGroup }: { initialGroup?: string | null }) {
  useTheme();
  const router = useRouter();
  const [group, setGroup] = useState<string | null>(initialGroup ?? null);
  const [picking, setPicking] = useState(false);
  const [explainer, setExplainer] = useState(false);
  const pool = usePeekPool(group);
  const p = pool.data;

  useEffect(() => {
    if (initialGroup) setGroup(initialGroup);
  }, [initialGroup]);

  useEffect(() => {
    let live = true;
    void explainerSeen().then((seen) => live && !seen && setExplainer(true));
    return () => {
      live = false;
    };
  }, []);

  const closeExplainer = () => {
    markExplainerSeen();
    setExplainer(false);
  };

  const groupId = p?.group?.group_id ?? null;
  const openHistory = () =>
    groupId && router.push({ pathname: '/earn/history', params: { group: groupId } });
  const openShare = () =>
    groupId && router.push({ pathname: '/earn/share', params: { group: groupId } });

  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 14, gap: 10 }}>
      <PoolExplainer visible={explainer} onClose={closeExplainer} />
      <Txt
        size={14}
        weight={500}
        lh={1.4}
        color={tc('#C9CEC8', 'fg')}
        style={{ paddingHorizontal: 2 }}
      >
        Get paid cash for adding intel to your chats.
      </Txt>
      {!p ? (
        pool.isError ? (
          <Txt size={14} color={tc(MUTED, 'fg')} center style={{ marginTop: 30 }}>
            Couldn&rsquo;t load Peek Pool. Pull to refresh.
          </Txt>
        ) : (
          <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />
        )
      ) : !p.group ? (
        <Txt size={14} color={tc(MUTED, 'fg')} center lh={1.45} style={{ marginTop: 30 }}>
          Peek Pool starts once you&rsquo;re in a group.
        </Txt>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pill
              label={p.group.label}
              chevron={p.groups.length > 1}
              onPress={p.groups.length > 1 ? () => setPicking(true) : undefined}
            />
            <Pill label={monthName(p.month)} chevron={false} />
          </View>
          {!p.enabled ? (
            <Txt size={12.5} color={tc(htg.poolLink, 'fg')} lh={1.4}>
              Peek Pool is in preview. Only admins can see this.
            </Txt>
          ) : null}
          <PoolSummary p={p} />
          {p.me.eligible ? (
            <>
              <PoolCard>
                <Pressable
                  onPress={openHistory}
                  style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                >
                  <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc(MUTED, 'fg')}>
                    WHO PEEKED · 14 DAYS
                  </Txt>
                  <Txt size={12} weight={600} color={tc(htg.poolLink, 'fg')}>
                    {p.reads} peeks · History ›
                  </Txt>
                </Pressable>
                <Pressable onPress={openHistory} accessibilityLabel="Peek history">
                  <PoolChart days={p.chart} />
                </Pressable>
              </PoolCard>
              <BandTiles bands={p.bands} />
              <ShareCard p={p} onPress={openShare} />
            </>
          ) : (
            <>
              <Pressable
                onPress={openHistory}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: 10,
                  paddingHorizontal: 14,
                  borderRadius: 14,
                  backgroundColor: tc('#171A18', 'bg'),
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Txt size={13} weight={600} color={tc('#C9CEC8', 'fg')}>
                  {p.reads} {p.reads === 1 ? 'peek' : 'peeks'} into your group
                </Txt>
                <Txt size={13} weight={600} color={tc(htg.poolLink, 'fg')}>
                  History ›
                </Txt>
              </Pressable>
              <Eligibility
                p={p}
                onUpgrade={() =>
                  router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'pro' } })
                }
              />
            </>
          )}
          <Pressable
            onPress={() => setExplainer(true)}
            hitSlop={8}
            style={{ alignSelf: 'center', paddingVertical: 8 }}
          >
            <Txt size={12.5} weight={600} color={tc(MUTED, 'fg')}>
              How Peek Pool works
            </Txt>
          </Pressable>
        </>
      )}

      <Sheet visible={picking} onClose={() => setPicking(false)}>
        <View style={{ gap: 6, paddingBottom: 8 }}>
          {p?.groups.map((g) => (
            <Pressable
              key={g.group_id}
              onPress={() => {
                setGroup(g.group_id);
                setPicking(false);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 14,
                paddingHorizontal: 4,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Txt font="mono" size={15} weight={700}>
                {g.label}
              </Txt>
              {g.group_id === groupId ? (
                <Ionicons name="checkmark" size={20} color={tc(htg.verified, 'fg')} />
              ) : null}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function PoolSummary({ p }: { p: PeekPool }) {
  useTheme();
  const groupPct = p.gross_cents > 0 ? Math.round((p.group_cents / p.gross_cents) * 100) : p.pct;
  return (
    <PoolCard>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc(MUTED, 'fg')}>
          GROUP POOL THIS MONTH
        </Txt>
        <Txt size={11.5} color={tc(MUTED, 'fg')}>
          Pays out {dayMonth(p.pays_out)}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <Txt font="mono" size={42} weight={600} tracking={-2.1} color={tc(htg.verified, 'fg')}>
          {formatMoney(p.pool_cents)}
        </Txt>
        <Txt size={12} weight={600} color={tc('#C9CEC8', 'fg')}>
          from {formatMoney(p.gross_cents)} in peeks
        </Txt>
      </View>
      <View style={{ gap: 6 }}>
        <View
          style={{
            flexDirection: 'row',
            height: 10,
            borderRadius: 5,
            overflow: 'hidden',
            backgroundColor: tc('#3A3F3B', 'bg'),
          }}
        >
          <View style={{ flex: Math.max(groupPct, 1), backgroundColor: tc(htg.verified, 'bg') }} />
          <View style={{ flex: Math.max(100 - groupPct, 1) }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size={11.5} color={tc('#A9B0A9', 'fg')}>
            <Txt size={11.5} weight={700} color={tc(htg.verified, 'fg')}>
              {p.pct}%
            </Txt>{' '}
            to the group · {formatMoney(p.group_cents)}
          </Txt>
          <Txt size={11.5} color={tc('#A9B0A9', 'fg')}>
            {100 - p.pct}% htg · {formatMoney(p.htg_cents)}
          </Txt>
        </View>
      </View>
      {p.boost_cents > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderRadius: 12,
            backgroundColor: tc('rgba(123,0,255,0.18)', 'bg'),
          }}
        >
          <Avatar name="Jaryd" path={null} seed="jaryd" size={22} />
          <Txt size={12.5} style={{ flex: 1 }}>
            Boosted by Jaryd
          </Txt>
          <Txt size={12.5} weight={700} color={tc(htg.verified, 'fg')}>
            +{formatMoney(p.boost_cents)}
          </Txt>
        </View>
      ) : null}
    </PoolCard>
  );
}

function ShareCard({ p, onPress }: { p: PeekPool; onPress: () => void }) {
  useTheme();
  const me = useMe().data;
  const plan = PLAN_NAME[p.me.plan ?? ''] ?? 'Pro';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Your share">
      <InkCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ borderRadius: 24, borderWidth: 2, borderColor: tc('#111111', 'line') }}>
          <Avatar
            name={me?.profile.name}
            path={me?.profile.avatar_path}
            seed={me?.profile.id}
            size={44}
          />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt size={14} weight={700} color={tc('#111111', 'fg')}>
            Your share · {p.me.share_pct}%
          </Txt>
          <Txt size={12} color={tc('#5B625C', 'fg')}>
            ✓ Eligible · {plan} · renewed · {p.me.answers_needed}+ answers
          </Txt>
        </View>
        <Txt font="mono" size={24} weight={600} tracking={-1} color={tc('#111111', 'fg')}>
          {formatMoney(Math.floor(p.me.amount_cents / 100) * 100)}
        </Txt>
        <Ionicons name="chevron-forward" size={20} color={tc('#111111', 'fg')} />
      </InkCard>
    </Pressable>
  );
}

function Check({ done }: { done: boolean }) {
  useTheme();
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: done ? tc('#111111', 'line') : tc('#B9BDB7', 'line'),
        backgroundColor: done ? tc(htg.verified, 'bg') : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {done ? <Ionicons name="checkmark" size={14} color={tc('#111111', 'fg')} /> : null}
    </View>
  );
}

function Step({
  done,
  title,
  sub,
  children,
}: {
  done: boolean;
  title: string;
  sub: string;
  children?: React.ReactNode;
}) {
  useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start' }}>
      <Check done={done} />
      <View style={{ flex: 1, gap: 5 }}>
        <Txt size={14.5} weight={700} color={tc('#111111', 'fg')}>
          {title}
        </Txt>
        <Txt size={12.5} color={tc('#5B625C', 'fg')}>
          {sub}
        </Txt>
        {children}
      </View>
    </View>
  );
}

/** [E2a] Pro or Ultimate · 10 answers here · one full-price renewal. */
function Eligibility({ p, onUpgrade }: { p: PeekPool; onUpgrade: () => void }) {
  useTheme();
  const m = p.me;
  const answered = Math.min(m.answers, m.answers_needed);
  const done = [m.pro_or_ultimate, m.answers >= m.answers_needed, m.renewed].filter(Boolean).length;
  const plan = PLAN_NAME[m.plan ?? ''];
  return (
    <InkCard flat>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc('#5B625C', 'fg')}>
          YOUR ELIGIBILITY
        </Txt>
        <Txt font="mono" size={12} weight={700} color={tc('#111111', 'fg')}>
          {done} of 3
        </Txt>
      </View>
      <Step
        done={m.pro_or_ultimate}
        title="Pro or Ultimate"
        sub={
          m.pro_or_ultimate
            ? `You're on ${plan}`
            : `You're on ${plan ?? 'no plan'}. Upgrade to qualify.`
        }
      />
      <Step
        done={m.answers >= m.answers_needed}
        title={`Answer ${m.answers_needed} questions`}
        sub={`${answered} of ${m.answers_needed} in ${p.group?.label ?? 'this group'}`}
      >
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {Array.from({ length: m.answers_needed }, (_, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 3,
                backgroundColor: i < answered ? tc(htg.pool, 'bg') : tc('#E2E4DF', 'bg'),
              }}
            />
          ))}
        </View>
      </Step>
      <Step
        done={m.renewed}
        title="Renew once"
        sub={
          m.renewed
            ? 'Renewed at full price'
            : m.renews_at && m.pro_or_ultimate
              ? `${plan} renews ${shortDate(m.renews_at)}`
              : 'Your first full-price renewal counts'
        }
      />
      <View
        style={{
          paddingTop: 9,
          borderTopWidth: 1.5,
          borderStyle: 'dashed',
          borderTopColor: tc('rgba(17,17,17,0.15)', 'line'),
          gap: 10,
        }}
      >
        <Txt size={12.5} lh={1.4} color={tc('#5B625C', 'fg')}>
          {m.reads > 0
            ? `Your answers were peeked ${m.reads} ${m.reads === 1 ? 'time' : 'times'} this month.${
                m.could_cents > 0 ? ` You could have earnt ${exactMoney(m.could_cents)}.` : ''
              } Once you're eligible, peeks on your answers count toward your share.`
            : "Once you're eligible, peeks on your answers count toward your share."}
        </Txt>
        {!m.pro_or_ultimate ? (
          <Pressable
            onPress={onUpgrade}
            accessibilityRole="button"
            style={({ pressed }) => ({
              height: 46,
              borderRadius: 23,
              backgroundColor: tc('#111111', 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Txt size={15} weight={700} color={tc('#FFFFFF', 'fg')}>
              Upgrade to Pro
            </Txt>
          </Pressable>
        ) : null}
      </View>
    </InkCard>
  );
}
