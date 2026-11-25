import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { useRefreshMe } from '@/features/account/useMe';
import { StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { githubReason, RevenueError, startGitHub } from '@/features/revenue/api';

const INK = '#111111';
const STRIPE_LOGO = require('../../assets/images/stripe-icon.png');
const REVENUECAT_LOGO = require('../../assets/images/revenuecat-icon.png');

const EXPLAINERS = {
  safe: {
    title: 'Is this safe?',
    body: [
      'Keys are read-only. They can see subscription totals, nothing else: no cards, no customers, no charges or refunds.',
      'We store the key so we can re-check your band once a month. Disconnect any time in Settings and it is deleted, and it is deleted with your account.',
      'Other members only see your band, unless you choose to show your exact MRR.',
    ],
  },
  why: {
    title: 'Why revenue?',
    body: [
      'Groups are built around founders at the same stage. A $2k founder and a $40k founder have different problems.',
      'Verifying keeps every group honest: nobody can claim a band they are not in.',
      'No revenue yet? Join Pre-revenue with your GitHub commits.',
    ],
  },
} as const;

/** [O3] Verify your revenue: Stripe, RevenueCat, or GitHub for pre-revenue. */
export default function Revenue() {
  const router = useRouter();
  const refresh = useRefreshMe();
  const { reconnect } = useLocalSearchParams<{ reconnect?: string }>();
  const [sheet, setSheet] = useState<keyof typeof EXPLAINERS | null>(null);
  const [githubPending, setGithubPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const github = async () => {
    setGithubPending(true);
    setError(null);
    try {
      const { url, redirect } = await startGitHub();
      const result = await WebBrowser.openAuthSessionAsync(url, redirect);
      if (result.type !== 'success') return;
      const params = new URL(result.url).searchParams;
      if (params.get('status') !== 'ok') {
        setError(githubReason(params.get('reason'), params.get('commits')));
        return;
      }
      await refresh();
      router.push({ pathname: '/onboarding/verified', params: { reconnect } });
    } catch (caught) {
      setError(caught instanceof RevenueError ? caught.message : 'GitHub verification failed. Try again.');
    } finally {
      setGithubPending(false);
    }
  };

  const explainer = sheet ? EXPLAINERS[sheet] : null;

  return (
    <StepScreen step="revenue" title="Verify your revenue" subtitle="Read-only. We use it to put you in the right group.">
      <View style={{ gap: 12 }}>
        <ProviderRow
          provider="stripe"
          title="Stripe"
          subtitle="Web and SaaS"
          onPress={() => router.push({ pathname: '/onboarding/key', params: { provider: 'stripe', reconnect } })}
        />
        <ProviderRow
          provider="revenuecat"
          title="RevenueCat"
          subtitle="iOS and Android apps"
          onPress={() => router.push({ pathname: '/onboarding/key', params: { provider: 'revenuecat', reconnect } })}
        />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />
        <Txt font="mono" size={11} weight={600} color="#FFFFFF" tracking={1}>
          NO REVENUE YET?
        </Txt>
        <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />
      </View>

      <ProviderRow
        provider="github"
        title={githubPending ? 'Waiting for GitHub…' : 'GitHub'}
        subtitle="Join Pre-revenue with your commits from the last 90 days"
        onPress={() => void github()}
        disabled={githubPending}
      />
      {error ? (
        <Txt size={14} lh={1.4} color="#FFD2CC">
          {error}
        </Txt>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <InfoChip label="Is this safe?" onPress={() => setSheet('safe')} />
        <InfoChip label="Why revenue?" onPress={() => setSheet('why')} />
      </View>

      <Sheet visible={sheet !== null} onClose={() => setSheet(null)}>
        {explainer ? (
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <Txt font="mono" size={22} weight={500} tracking={-0.8}>
              {explainer.title}
            </Txt>
            {explainer.body.map((line) => (
              <Txt key={line} size={15.5} lh={1.45}>
                {line}
              </Txt>
            ))}
          </View>
        ) : null}
      </Sheet>
    </StepScreen>
  );
}

const LOGO_SIZE = 40;

function ProviderLogo({ provider }: { provider: 'stripe' | 'revenuecat' | 'github' }) {
  const tile = { width: LOGO_SIZE, height: LOGO_SIZE, borderRadius: 10 };
  if (provider === 'github') {
    return (
      <View style={[tile, { backgroundColor: INK, alignItems: 'center', justifyContent: 'center' }]}>
        <Ionicons name="logo-github" size={24} color="#FFFFFF" />
      </View>
    );
  }
  return <Image source={provider === 'stripe' ? STRIPE_LOGO : REVENUECAT_LOGO} style={tile} contentFit="cover" />;
}

function ProviderRow({
  provider,
  title,
  subtitle,
  onPress,
  disabled,
}: {
  provider: 'stripe' | 'revenuecat' | 'github';
  title: string;
  subtitle: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <StickerCard onPress={disabled ? undefined : onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <ProviderLogo provider={provider} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt size={17} weight={700} color={INK}>
          {title}
        </Txt>
        <Txt size={14} lh={1.35} color="rgba(17,17,17,0.65)">
          {subtitle}
        </Txt>
      </View>
      <Ionicons name="chevron-forward" size={20} color={INK} />
    </StickerCard>
  );
}

function InfoChip({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        height: 34,
        paddingHorizontal: 14,
        borderRadius: 17,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.6)',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Txt size={13.5} weight={600} color="#FFFFFF">
        {label}
      </Txt>
    </Pressable>
  );
}
