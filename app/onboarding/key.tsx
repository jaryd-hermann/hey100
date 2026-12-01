import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Field } from '@/components/ui/Field';
import { Txt } from '@/components/ui/Txt';
import { useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { revenueCatProjects, RevenueError, verifyRevenueCat, verifyStripe } from '@/features/revenue/api';

const INK = '#111111';

const GUIDE = {
  stripe: {
    name: 'Stripe',
    label: 'Restricted key',
    placeholder: 'rk_live_…',
    steps: [
      'Stripe → Developers → API keys → Create restricted key',
      'Pick “Provide this key to a third party application”',
      'Name it htg.chat and paste htg.chat as the URL',
      'Set Subscriptions to Read (and Charges to Read to show your sales), leave the rest as None',
      'Create, then copy the key',
    ],
    link: 'https://dashboard.stripe.com/apikeys',
  },
  revenuecat: {
    name: 'RevenueCat',
    label: 'Secret API key (v2)',
    placeholder: 'sk_…',
    steps: [
      'RevenueCat → Project settings → API keys',
      'New secret API key, version V2',
      'Charts metrics: Read, Project configuration: Read',
      'Generate, then copy the key',
    ],
    link: 'https://app.revenuecat.com/',
  },
} as const;

type Project = { id: string; name: string };

/** [O4] Paste a read-only key. RevenueCat adds a project pick before verifying. */
export default function Key() {
  const router = useRouter();
  const refresh = useRefreshMe();
  const { provider: raw, reconnect } = useLocalSearchParams<{ provider?: string; reconnect?: string }>();
  const provider = raw === 'revenuecat' ? 'revenuecat' : 'stripe';
  const guide = GUIDE[provider];

  const [key, setKey] = useState('');
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paste = async () => {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (text) {
      setKey(text);
      setError(null);
      setProjects(null);
    }
  };

  const verify = async () => {
    setPending(true);
    setError(null);
    try {
      if (provider === 'revenuecat' && !projects) {
        const list = await revenueCatProjects(key);
        if (list.length === 0) throw new RevenueError('no_projects', 'That key has no projects.');
        setProjects(list);
        if (list.length > 1) return;
        setProjectId(list[0].id);
        await finish(list[0].id);
        return;
      }
      await finish(projectId);
    } catch (caught) {
      setError(caught instanceof RevenueError ? caught.message : 'Verification failed. Try again.');
    } finally {
      setPending(false);
    }
  };

  const finish = async (project: string | null) => {
    const result = provider === 'stripe' ? await verifyStripe(key) : await verifyRevenueCat(key, project ?? '');
    if (result.status !== 'verified') throw new RevenueError(result.error ?? 'failed', 'We could not verify that account.');
    await refresh();
    router.push({ pathname: '/onboarding/verified', params: { reconnect } });
  };

  const choosingProject = provider === 'revenuecat' && projects && projects.length > 1;
  const label = provider === 'revenuecat' && !projects ? 'Continue' : 'Verify revenue';

  return (
    <StepScreen
      step="key"
      title={`Paste your ${guide.name} key`}
      footer={
        <StepButton
          step="key"
          label={label}
          disabled={!key.trim() || (choosingProject ? !projectId : false)}
          pending={pending}
          onPress={() => void verify()}
        />
      }
    >
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <Field
            style={{ flex: 1 }}
            label={guide.label}
            value={key}
            onChangeText={(value) => {
              setKey(value);
              setError(null);
              setProjects(null);
              setProjectId(null);
            }}
            placeholder={guide.placeholder}
            mono
            secureTextEntry
            revealable
            autoCapitalize="none"
            autoCorrect={false}
            accent={!!error}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => void paste()}
            style={({ pressed }) => ({
              height: 52,
              paddingHorizontal: 16,
              borderRadius: 14,
              backgroundColor: INK,
              justifyContent: 'center',
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Txt size={15} weight={700} color="#FFFFFF">
              Paste
            </Txt>
          </Pressable>
        </View>
        {error ? (
          <Txt size={14} lh={1.4} weight={600} color="#B00020">
            {error}
          </Txt>
        ) : null}
      </View>

      {choosingProject ? (
        <View style={{ gap: 10 }}>
          <Txt font="mono" size={12} weight={600} color={INK} tracking={1}>
            WHICH PROJECT?
          </Txt>
          {projects.map((project) => (
            <StickerCard
              key={project.id}
              selected={project.id === projectId}
              onPress={() => setProjectId(project.id)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <Txt size={16} weight={600} color={project.id === projectId ? '#0020A1' : INK}>
                {project.name}
              </Txt>
              {project.id === projectId ? <Ionicons name="checkmark-circle" size={22} color="#0020A1" /> : null}
            </StickerCard>
          ))}
        </View>
      ) : null}

      <StickerCard style={{ gap: 10 }}>
        <Txt size={16} weight={700} color={INK}>
          Where do I get this?
        </Txt>
        {guide.steps.map((step, i) => (
          <View key={step} style={{ flexDirection: 'row', gap: 10 }}>
            <Txt font="mono" size={14} weight={700} color={INK}>
              {i + 1}
            </Txt>
            <Txt size={14.5} lh={1.4} color={INK} style={{ flex: 1 }}>
              {step}
            </Txt>
          </View>
        ))}
        <Txt
          size={14.5}
          weight={700}
          color="#0020A1"
          accessibilityRole="link"
          onPress={() => void WebBrowser.openBrowserAsync(guide.link)}
          style={{ paddingTop: 2 }}
        >
          Open {guide.name} ↗
        </Txt>
      </StickerCard>

      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Ionicons name="shield-checkmark" size={20} color={INK} />
        <Txt size={14} lh={1.42} color={INK} style={{ flex: 1 }}>
          Read-only. It can't charge, refund or see cards. Disconnect any time.
        </Txt>
      </View>
    </StepScreen>
  );
}
