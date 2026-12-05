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

const PLAN_NAME: Record<string, string> = { member: 'Member', pro: 'Pro', ultimate: 'Ultimate' };

/** [E2][E2a] Earn → Peek Pool: the group's pool this month and your eligibility or share. */
export function PoolPane({ initialGroup }: { initialGroup?: string | null }) {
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
      <Txt size={14} weight={500} lh={1.4} color="#C9CEC8" style={{ paddingHorizontal: 2 }}>
        Get paid cash for adding intel to your chats.
      </Txt>
      {!p ? (
        pool.isError ? (
          <Txt size={14} color={MUTED} center style={{ marginTop: 30 }}>
            Couldn&rsquo;t load Peek Pool. Pull to refresh.
          </Txt>
        ) : (
          <ActivityIndicator color={MUTED} style={{ marginTop: 30 }} />
        )
      ) : !p.group ? (
        <Txt size={14} color={MUTED} center lh={1.45} style={{ marginTop: 30 }}>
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
            <Txt size={12.5} color={htg.poolLink} lh={1.4}>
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
                  <Txt font="mono" size={10.5} weight={600} tracking={1} color={MUTED}>
                    WHO PEEKED · 14 DAYS
                  </Txt>
                  <Txt size={12} weight={600} color={htg.poolLink}>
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
                  backgroundColor: '#171A18',
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Txt size={13} weight={600} color="#C9CEC8">
                  {p.reads} {p.reads === 1 ? 'peek' : 'peeks'} into your group
                </Txt>
                <Txt size={13} weight={600} color={htg.poolLink}>
                  History ›
                </Txt>
              </Pressable>
              <Eligibility p={p} onUpgrade={() => router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'pro' } })} />
            </>
          )}
          <Pressable onPress={() => setExplainer(true)} hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 8 }}>
            <Txt size={12.5} weight={600} color={MUTED}>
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
              {g.group_id === groupId ? <Ionicons name="checkmark" size={20} color={htg.verified} /> : null}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function PoolSummary({ p }: { p: PeekPool }) {
  const groupPct = p.gross_cents > 0 ? Math.round((p.group_cents / p.gross_cents) * 100) : p.pct;
  return (
    <PoolCard>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt font="mono" size={10.5} weight={600} tracking={1} color={MUTED}>
          GROUP POOL THIS MONTH
        </Txt>
        <Txt size={11.5} color={MUTED}>
          Pays out {dayMonth(p.pays_out)}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <Txt font="mono" size={42} weight={600} tracking={-2.1} color={htg.verified}>
          {formatMoney(p.pool_cents)}
        </Txt>
        <Txt size={12} weight={600} color="#C9CEC8">
          from {formatMoney(p.gross_cents)} in peeks
        </Txt>
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: '#3A3F3B' }}>
          <View style={{ flex: Math.max(groupPct, 1), backgroundColor: htg.verified }} />
          <View style={{ flex: Math.max(100 - groupPct, 1) }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size={11.5} color="#A9B0A9">
            <Txt size={11.5} weight={700} color={htg.verified}>
              {p.pct}%
            </Txt>{' '}
            to the group · {formatMoney(p.group_cents)}
          </Txt>
          <Txt size={11.5} color="#A9B0A9">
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
            backgroundColor: 'rgba(123,0,255,0.18)',
          }}
        >
          <Avatar name="Jaryd" path={null} seed="jaryd" size={22} />
          <Txt size={12.5} style={{ flex: 1 }}>
            Boosted by Jaryd
          </Txt>
          <Txt size={12.5} weight={700} color={htg.verified}>
            +{formatMoney(p.boost_cents)}
          </Txt>
        </View>
      ) : null}
    </PoolCard>
  );
}

function ShareCard({ p, onPress }: { p: PeekPool; onPress: () => void }) {
  const me = useMe().data;
  const plan = PLAN_NAME[p.me.plan ?? ''] ?? 'Pro';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Your share">
      <InkCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ borderRadius: 24, borderWidth: 2, borderColor: '#111111' }}>
          <Avatar name={me?.profile.name} path={me?.profile.avatar_path} seed={me?.profile.id} size={44} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt size={14} weight={700} color="#111111">
            Your share · {p.me.share_pct}%
          </Txt>
          <Txt size={12} color="#5B625C">
            ✓ Eligible · {plan} · renewed · {p.me.answers_needed}+ answers
          </Txt>
        </View>
        <Txt font="mono" size={24} weight={600} tracking={-1} color="#111111">
          {formatMoney(Math.floor(p.me.amount_cents / 100) * 100)}
        </Txt>
        <Ionicons name="chevron-forward" size={20} color="#111111" />
      </InkCard>
    </Pressable>
  );
}

function Check({ done }: { done: boolean }) {
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: done ? '#111111' : '#B9BDB7',
        backgroundColor: done ? htg.verified : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {done ? <Ionicons name="checkmark" size={14} color="#111111" /> : null}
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
  return (
    <View style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start' }}>
      <Check done={done} />
      <View style={{ flex: 1, gap: 5 }}>
        <Txt size={14.5} weight={700} color="#111111">
          {title}
        </Txt>
        <Txt size={12.5} color="#5B625C">
          {sub}
        </Txt>
        {children}
      </View>
    </View>
  );
}

/** [E2a] Pro or Ultimate · 10 answers here · one full-price renewal. */
function Eligibility({ p, onUpgrade }: { p: PeekPool; onUpgrade: () => void }) {
  const m = p.me;
  const answered = Math.min(m.answers, m.answers_needed);
  const done = [m.pro_or_ultimate, m.answers >= m.answers_needed, m.renewed].filter(Boolean).length;
  const plan = PLAN_NAME[m.plan ?? ''];
  return (
    <InkCard>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt font="mono" size={10.5} weight={600} tracking={1} color="#5B625C">
          YOUR ELIGIBILITY
        </Txt>
        <Txt font="mono" size={12} weight={700} color="#111111">
          {done} of 3
        </Txt>
      </View>
      <Step
        done={m.pro_or_ultimate}
        title="Pro or Ultimate"
        sub={m.pro_or_ultimate ? `You're on ${plan}` : `You're on ${plan ?? 'no plan'}. Upgrade to qualify.`}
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
                backgroundColor: i < answered ? htg.pool : '#E2E4DF',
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
      <View style={{ paddingTop: 9, borderTopWidth: 1.5, borderStyle: 'dashed', borderTopColor: 'rgba(17,17,17,0.15)', gap: 10 }}>
        <Txt size={12.5} lh={1.4} color="#5B625C">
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
              backgroundColor: '#111111',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Txt size={15} weight={700} color="#FFFFFF">
              Upgrade to Pro
            </Txt>
          </Pressable>
        ) : null}
      </View>
    </InkCard>
  );
}
