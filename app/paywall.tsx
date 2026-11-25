import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Wordmark } from '@/components/brand/Logo';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { AccountMenuButton } from '@/features/account/AccountMenuButton';
import { useRefreshMe, type Me } from '@/features/account/useMe';
import { usePlacement } from '@/features/onboarding/usePlacement';
import { openLegal } from '@/lib/legal';
import { getPlanPrices, purchasePlan, restorePurchases, syncPlan, type PaidPlan } from '@/lib/purchases';
import { getSupabase } from '@/lib/supabase';
import { htg } from '@/theme/tokens';

const PLANS: { id: PaidPlan; name: string; price: string; benefits: string[] }[] = [
  {
    id: 'member',
    name: 'Member',
    price: '$4.99',
    benefits: ['Your group chat and daily question', 'Threads, reactions and DMs', 'Peek with invite credits', 'TLDR: 5 asks a month'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '$17.99',
    benefits: [
      'Everything in Member',
      '3 peeks a week into groups up to 2 bands above',
      'Any category, plus invite credits',
      'Unlimited TLDR asks',
    ],
  },
  {
    id: 'ultimate',
    name: 'Ultimate',
    price: '$38.99',
    benefits: [
      'Everything in Pro',
      'Unlimited peeks into any group above',
      'Full chat history in groups above',
      'Eavesdrop on higher groups, with their insights in TLDR',
    ],
  },
];

/** `profiles.plan` is set by sync-plan or, failing that, the webhook. Wait briefly for either. */
async function waitForPlan(target?: PaidPlan): Promise<boolean> {
  const done = (plan: string | null | undefined) => (target ? plan === target : !!plan && plan !== 'none');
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

/** [PW] Hard paywall after placement. `···` keeps Log out and Delete account reachable.
 *  With `upgrade=1` (from Settings) it can be closed and returns where it came from. */
export default function Paywall() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const refresh = useRefreshMe();
  const params = useLocalSearchParams<{ plan?: string; upgrade?: string }>();
  const upgrade = params.upgrade === '1';
  const placement = usePlacement({ place: false });
  const [selected, setSelected] = useState<PaidPlan>(params.plan === 'ultimate' || params.plan === 'member' ? params.plan : 'pro');
  const [prices, setPrices] = useState<Partial<Record<PaidPlan, string>>>({});
  const [pending, setPending] = useState<'buy' | 'restore' | null>(null);

  useEffect(() => {
    void getPlanPrices().then(setPrices);
  }, []);

  const unlock = async (target?: PaidPlan) => {
    if (await waitForPlan(upgrade ? target : undefined)) {
      await refresh();
      if (upgrade) router.back();
      else router.replace('/(tabs)/chats');
      return;
    }
    Alert.alert('Almost there', 'Your purchase went through. Access can take a minute to unlock; tap Restore if it does not.');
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
    else if (!result.plan) Alert.alert('Nothing to restore', 'No active htg.chat subscription on this Apple ID.');
    else await unlock();
    setPending(null);
  };

  const p = placement.data;
  const plan = PLANS.find((item) => item.id === selected)!;
  const answered = p?.answers_today ?? 0;
  const headline = answered > 0 ? `${answered} founders answered today.` : `${p?.member_count ?? 'Founders'} founders at your level.`;

  return (
    <View style={{ flex: 1, backgroundColor: '#000000', paddingTop: insets.top + 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 }}>
        {upgrade ? <Stack.Screen options={{ gestureEnabled: true }} /> : null}
        <Wordmark size={22} />
        {upgrade ? (
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
        ) : (
          <AccountMenuButton />
        )}
      </View>

      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
        <Txt font="mono" size={28} weight={500} color="#FFFFFF" tracking={-1.2} lh={1.15}>
          {headline}{' '}
          <Txt font="mono" size={28} weight={500} color={htg.verified} tracking={-1.2}>
            {answered > 0 ? 'See what they said.' : 'See what they say.'}
          </Txt>
        </Txt>

        {p ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <AvatarStack people={p.members} ring="#000000" />
            <Txt size={14} weight={600} color="#A9B0A9">
              {p.label}
            </Txt>
          </View>
        ) : null}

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
                  height: 62,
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
                <Txt size={17} weight={700} color={active ? htg.verifiedInk : '#FFFFFF'} style={{ flex: 1 }}>
                  {item.name}
                </Txt>
                <Txt font="mono" size={16} weight={700} color={active ? htg.verifiedInk : '#FFFFFF'}>
                  {prices[item.id] ?? item.price}
                  <Txt size={13} color={active ? htg.verifiedInk : 'rgba(255,255,255,0.6)'}>
                    /mo
                  </Txt>
                </Txt>
              </Pressable>
            );
          })}
        </View>

        <View style={{ gap: 12, paddingHorizontal: 4 }}>
          {plan.benefits.map((benefit) => (
            <View key={benefit} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <Ionicons name="checkmark-circle" size={19} color={htg.verified} style={{ marginTop: 1 }} />
              <Txt size={15} lh={1.4} color="#FFFFFF" style={{ flex: 1 }}>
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
          {plan.name} is {prices[plan.id] ?? plan.price} a month, renewing automatically until you cancel in your App Store settings.
        </Txt>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
          <FooterLink label="Terms" onPress={() => openLegal('terms')} />
          <FooterLink label="Privacy" onPress={() => openLegal('privacy')} />
          <FooterLink label={pending === 'restore' ? 'Restoring…' : 'Restore'} onPress={() => void restore()} disabled={pending !== null} />
        </View>
      </View>
    </View>
  );
}

function FooterLink({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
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
