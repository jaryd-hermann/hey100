import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Switch, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { SAVED_STEP } from '@/features/onboarding/steps';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { ProviderLogo } from '@/features/revenue/ProviderLogo';
import { getSupabase } from '@/lib/supabase';

const INK = '#111111';
const CHECK = require('../../assets/images/octagon-check.png');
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
          <Image source={CHECK} style={{ width: 18, height: 18 }} contentFit="contain" />
          <Txt font="mono" size={12} weight={700} color={INK} tracking={1.2} style={{ flex: 1 }}>
            VERIFIED · {revenue ? PROVIDER[revenue.provider] : ''}
          </Txt>
          {revenue ? <ProviderLogo provider={revenue.provider} size={28} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {github ? null : <Glyph source={glyphs.coin} size={38} />}
          <Txt font="mono" size={44} weight={700} color={INK} tracking={-2}>
            {github ? `${revenue?.commits_90d ?? 0}` : formatMrr(revenue?.mrr_cents)}
          </Txt>
        </View>
        <Txt size={14} color="rgba(17,17,17,0.65)">
          {github
            ? 'commits · last 90 days'
            : `MRR · last 30 days${revenue?.subscriptions != null ? ` · ${revenue.subscriptions} subscriptions` : ''}`}
        </Txt>
        {!github && revenue?.sales_30d_cents != null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Txt size={14} weight={600} color={INK}>
              Sales · last {revenue.provider === 'revenuecat' ? 28 : 30} days
            </Txt>
            <Txt font="mono" size={17} weight={700} color={INK}>
              {formatMrr(revenue.sales_30d_cents)}
            </Txt>
          </View>
        ) : null}
        <View style={{ height: 1, backgroundColor: 'rgba(17,17,17,0.15)' }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Txt size={14} weight={600} color={INK}>
            Your band
          </Txt>
          <View style={{ paddingHorizontal: 13, paddingVertical: 6, borderRadius: 11, backgroundColor: '#FFFF00', borderWidth: 2, borderColor: INK }}>
            <Txt font="mono" size={17} weight={700} color={INK}>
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
          <Switch value={showExact} onValueChange={setShowExact} trackColor={{ false: INK, true: '#00C800' }} ios_backgroundColor={INK} />
        </StickerCard>
      )}
    </StepScreen>
  );
}
