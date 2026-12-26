import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe, type Me } from '@/features/account/useMe';
import { usePlacement } from '@/features/onboarding/usePlacement';
import { captureEvent } from '@/lib/analytics';
import { useFlag } from '@/lib/flags';
import { openLegal } from '@/lib/legal';
import {
  getPlanIntros,
  getPlanPrices,
  introLength,
  purchasePlan,
  restorePurchases,
  storeAccountLabel,
  storeName,
  syncPlan,
  waitForPurchasesIdentity,
  type PaidPlan,
  type PlanIntro,
} from '@/lib/purchases';
import { getSupabase } from '@/lib/supabase';
import { htg } from '@/theme/tokens';
import { ForceDark } from '@/theme/ThemeProvider';

const CHECK = require('../assets/images/octagon-check.png');

const PLANS: {
  id: PaidPlan;
  name: string;
  tagline: string;
  price: string;
  benefits: (band: string) => string[];
}[] = [
  {
    id: 'member',
    name: 'Member',
    tagline: 'Your group chat',
    price: '$4.99',
    benefits: (band) => [
      band ? `Your ${band} group chat` : 'Your group chat',
      'Daily question + full history',
      'Threads, reactions and DMs',
      '5 TLDR asks a month',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'Peek 2 groups above',
    price: '$17.99',
    benefits: () => [
      'Everything in Member',
      'Peek 2 groups above you',
      '3 peeks a week',
      'Unlimited TLDR asks',
    ],
  },
  {
    id: 'ultimate',
    name: 'Ultimate',
    tagline: 'Every group above',
    price: '$38.99',
    benefits: () => [
      'Everything in Pro',
      'Peek every group above, unlimited',
      'Full chat history above you',
      'Eavesdrop with alerts + Summary',
    ],
  },
];

/** `profiles.plan` is set by sync-plan or, failing that, the webhook. Wait briefly for either. */
async function waitForPlan(target?: PaidPlan): Promise<boolean> {
  const done = (plan: string | null | undefined) =>
    target ? plan === target : !!plan && plan !== 'none';
  const synced = await syncPlan();
  if (done(synced)) return true;
  const db = getSupabase();
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const { data } = (await db?.rpc('me')) ?? {};
    if (done((data as Me | null)?.plan)) return true;
  }
  return false;
}

/** [PW] Hard paywall after placement.
 *  With `upgrade=1` (from Settings) it can be closed and returns where it came from. */
export default function Paywall() {
  return (
    <ForceDark>
      <PaywallScreen />
    </ForceDark>
  );
}

function PaywallScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const refresh = useRefreshMe();
  const params = useLocalSearchParams<{ plan?: string; upgrade?: string }>();
  const upgrade = params.upgrade === '1';
  const placement = usePlacement({ place: false });
  const me = useMe();
  const peekPool = useFlag('peek_pool');
  const jaryd = useQuery({
    queryKey: ['jaryd-dm'],
    enabled: !upgrade,
    queryFn: async () => (await getSupabase()!.rpc('open_jaryd_dm')).data ?? null,
  });
  const expiresAt = me.data?.profile.plan_expires_at;
  const lapsed = !upgrade && !!expiresAt && new Date(expiresAt).getTime() < Date.now();
  const [selected, setSelected] = useState<PaidPlan>(
    params.plan === 'ultimate' || params.plan === 'member' ? params.plan : 'pro',
  );
  const [prices, setPrices] = useState<Partial<Record<PaidPlan, string>>>({});
  const [intros, setIntros] = useState<Partial<Record<PaidPlan, PlanIntro>>>({});
  const [pending, setPending] = useState<'buy' | 'restore' | null>(null);

  useEffect(() => {
    void getPlanPrices().then(setPrices);
    void getPlanIntros().then(setIntros);
  }, []);

  // Re-check RevenueCat directly when landing on the hard paywall so a delayed or
  // missed renewal webhook never strands a paying member after signing back in.
  useEffect(() => {
    if (upgrade) return;
    let cancelled = false;
    void (async () => {
      await waitForPurchasesIdentity();
      const synced = await syncPlan();
      if (cancelled || !synced || synced === 'none') return;
      await refresh();
      if (!cancelled) router.replace('/(tabs)/chats');
    })();
    return () => {
      cancelled = true;
    };
  }, [upgrade, refresh, router]);

  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current || !me.data) return;
    viewed.current = true;
    captureEvent('paywall_viewed', { upgrade, lapsed });
  }, [me.data, upgrade, lapsed]);

  const unlock = async (target?: PaidPlan) => {
    if (await waitForPlan(upgrade ? target : undefined)) {
      await refresh();
      if (upgrade) router.back();
      else router.replace('/(tabs)/chats');
      return;
    }
    Alert.alert(
      'Almost there',
      'Your purchase went through. Access can take a minute to unlock; tap Restore if it does not.',
    );
  };

  const buy = async () => {
    setPending('buy');
    const result = await purchasePlan(selected);
    if (result.status === 'purchased') await unlock(selected);
    else if (result.status === 'unavailable') Alert.alert('Purchase unavailable', result.message);
    setPending(null);
  };

  const restore = async () => {
    setPending('restore');
    const result = await restorePurchases();
    if ('message' in result) Alert.alert('Restore failed', result.message);
    else if (!result.plan)
      Alert.alert(
        'Nothing to restore',
        `No active htg.chat subscription on this ${storeAccountLabel()}.`,
      );
    else await unlock();
    setPending(null);
  };

  const p = placement.data;
  const plan = PLANS.find((item) => item.id === selected)!;
  const founders = (n: number) => `${n} ${n === 1 ? 'founder' : 'founders'}`;
  return (
    <View style={{ flex: 1, backgroundColor: '#000000', paddingTop: insets.top + 6 }}>
      {upgrade ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 20 }}>
          <Stack.Screen options={{ gestureEnabled: true }} />
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : (
        // Without a plan, the Jaryd DM and Settings (delete account, legal) stay reachable (plan §11).
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: 20,
          }}
        >
          {jaryd.data ? (
            <Pressable
              onPress={() => router.push({ pathname: '/dm/[id]', params: { id: jaryd.data! } })}
              hitSlop={8}
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingVertical: 6,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: htg.idle,
              }}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={16} color="#FFFFFF" />
              <Txt size={13.5} weight={600} color="#FFFFFF">
                Message Jaryd
              </Txt>
            </Pressable>
          ) : (
            <View />
          )}
          <Pressable
            onPress={() => router.push('/settings')}
            hitSlop={10}
            accessibilityLabel="Settings"
          >
            <Ionicons name="settings-outline" size={24} color="#FFFFFF" />
          </Pressable>
        </View>
      )}

      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: upgrade ? 8 : 20, gap: 18 }}>
        <Txt font="mono" size={28} weight={500} color="#FFFFFF" tracking={-1.2} lh={1.15}>
          {founders(p?.member_count ?? 0)} at your level.{' '}
          <Txt font="mono" size={28} weight={500} color={htg.verified} tracking={-1.2}>
            {founders(p?.founders_above ?? 0)} above you.
          </Txt>
        </Txt>

        <Txt size={22} weight={600} color="#C9CEC8" lh={1.25} style={{ marginTop: -4 }}>
          {lapsed ? 'Your subscription ended. Pick a plan to get back in.' : 'Join the group chat'}
        </Txt>

        <View style={{ gap: 10 }}>
          {PLANS.map((item) => {
            const active = item.id === selected;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => setSelected(item.id)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  minHeight: 66,
                  paddingVertical: 12,
                  paddingHorizontal: 18,
                  borderRadius: 18,
                  backgroundColor: active ? htg.verified : htg.idle,
                }}
              >
                <Ionicons
                  name={active ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={active ? htg.verifiedInk : 'rgba(255,255,255,0.5)'}
                />
                <View style={{ flex: 1, gap: 1 }}>
                  <Txt size={17} weight={700} color={active ? htg.verifiedInk : '#FFFFFF'}>
                    {item.name}
                  </Txt>
                  <Txt size={13.5} color={active ? htg.verifiedInk : 'rgba(255,255,255,0.75)'}>
                    {item.tagline}
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 1 }}>
                  <Txt
                    font="mono"
                    size={16}
                    weight={700}
                    color={active ? htg.verifiedInk : '#FFFFFF'}
                  >
                    {intros[item.id]?.price ?? prices[item.id] ?? item.price}
                    <Txt size={13} color={active ? htg.verifiedInk : 'rgba(255,255,255,0.6)'}>
                      /mo
                    </Txt>
                  </Txt>
                  {intros[item.id] ? (
                    <Txt size={11.5} color={active ? htg.verifiedInk : 'rgba(255,255,255,0.6)'}>
                      {introLength(intros[item.id]!)}, then {prices[item.id] ?? item.price}
                    </Txt>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={{ gap: 14, paddingHorizontal: 4, paddingTop: 4 }}>
          {[
            ...plan.benefits(p?.band_label ?? ''),
            ...(peekPool && plan.id !== 'member' ? ['Eligible for Peek Pool earnings'] : []),
          ].map((benefit) => (
            <View key={benefit} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
              <Image source={CHECK} style={{ width: 24, height: 24 }} contentFit="contain" />
              <Txt size={17} weight={600} lh={1.35} color="#FFFFFF" style={{ flex: 1 }}>
                {benefit}
              </Txt>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 10, gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          disabled={pending !== null}
          onPress={() => void buy()}
          style={({ pressed }) => ({
            height: 56,
            borderRadius: 28,
            backgroundColor: '#FFFFFF',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pending ? 0.6 : pressed ? 0.85 : 1,
          })}
        >
          <Txt size={16} weight={700} color="#111111">
            {pending === 'buy' ? 'One sec…' : 'Continue'}
          </Txt>
        </Pressable>
        <Txt size={11.5} lh={1.4} color="rgba(255,255,255,0.55)" center>
          {intros[plan.id]
            ? `${plan.name} is ${intros[plan.id]!.price} a month for ${introLength(intros[plan.id]!)}, then ${prices[plan.id] ?? plan.price} a month`
            : `${plan.name} is ${prices[plan.id] ?? plan.price} a month`}
          {`, renewing automatically until you cancel in your ${storeName()} settings.`}
        </Txt>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <FooterLink label="Terms" onPress={() => openLegal('terms')} />
          <FooterLink label="Privacy" onPress={() => openLegal('privacy')} />
          <FooterLink
            label={pending === 'restore' ? 'Restoring…' : 'Restore'}
            onPress={() => void restore()}
            disabled={pending !== null}
          />
        </View>
      </View>
    </View>
  );
}

function FooterLink({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Txt
      size={13}
      weight={600}
      color="rgba(255,255,255,0.75)"
      accessibilityRole="button"
      onPress={disabled ? undefined : onPress}
      style={{ padding: 6 }}
    >
      {label}
    </Txt>
  );
}
