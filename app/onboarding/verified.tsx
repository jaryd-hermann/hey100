import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Switch, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { SAVED_STEP } from '@/features/onboarding/steps';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { getSupabase } from '@/lib/supabase';
import { htg } from '@/theme/tokens';

const INK = '#111111';
const PROVIDER = { stripe: 'STRIPE', revenuecat: 'REVENUECAT', github: 'GITHUB' } as const;

/** [O5] Verified ticket, and whether members see the exact MRR or only the band. */
export default function Verified() {
  const router = useRouter();
  const { reconnect } = useLocalSearchParams<{ reconnect?: string }>();
  const me = useMe();
  const refresh = useRefreshMe();
  const revenue = me.data?.revenue;
  const band = useBandLabel(revenue?.band_id);
  const [showExact, setShowExact] = useState(Boolean(me.data?.profile.show_exact_mrr));
  const [pending, setPending] = useState(false);

  const next = async () => {
    const db = getSupabase();
    const id = me.data?.profile.id;
    if (!db || !id) return;
    setPending(true);
    await db
      .from('profiles')
      .update(reconnect ? { show_exact_mrr: showExact } : { show_exact_mrr: showExact, onboarding_step: SAVED_STEP.sawVerified })
      .eq('id', id);
    await refresh();
    setPending(false);
    if (reconnect) router.dismissTo('/settings');
    else router.push('/onboarding/notifications');
  };

  const github = revenue?.provider === 'github';

  return (
    <StepScreen
      step="verified"
      back={false}
      title="You're verified."
      footer={<StepButton step="verified" label="Continue" pending={pending} onPress={() => void next()} />}
    >
      <StickerCard style={{ gap: 14, transform: [{ rotate: '-1.5deg' }], paddingVertical: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="checkmark-circle" size={18} color="#00A400" />
          <Txt font="mono" size={12} weight={700} color={INK} tracking={1.2}>
            VERIFIED · {revenue ? PROVIDER[revenue.provider] : ''}
          </Txt>
        </View>
        <Txt font="mono" size={44} weight={700} color={INK} tracking={-2}>
          {github ? `${revenue?.commits_90d ?? 0}` : formatMrr(revenue?.mrr_cents)}
        </Txt>
        <Txt size={14} color="rgba(17,17,17,0.65)">
          {github
            ? 'commits · last 90 days'
            : `MRR · last 30 days${revenue?.subscriptions != null ? ` · ${revenue.subscriptions} subscriptions` : ''}`}
        </Txt>
        <View style={{ height: 1, backgroundColor: 'rgba(17,17,17,0.15)' }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Txt size={14} weight={600} color={INK}>
            Your band
          </Txt>
          <View style={{ paddingHorizontal: 12, height: 30, borderRadius: 15, backgroundColor: htg.verified, justifyContent: 'center' }}>
            <Txt font="mono" size={14} weight={700} color={htg.verifiedInk}>
              {band ?? '…'}
            </Txt>
          </View>
        </View>
      </StickerCard>

      {github ? null : (
        <StickerCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Txt size={16} weight={700} color={INK}>
              Show exact MRR on profile
            </Txt>
            <Txt size={13.5} lh={1.35} color="rgba(17,17,17,0.65)">
              {showExact ? 'Members see your exact MRR.' : 'Members see your band only.'}
            </Txt>
          </View>
          <Switch value={showExact} onValueChange={setShowExact} trackColor={{ true: '#00C800' }} />
        </StickerCard>
      )}
    </StepScreen>
  );
}
