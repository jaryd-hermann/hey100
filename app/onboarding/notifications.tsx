import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { SAVED_STEP } from '@/features/onboarding/steps';
import { requestPushPermission } from '@/lib/onesignal';
import { getSupabase } from '@/lib/supabase';

const INK = '#111111';

const REASONS = [
  { emoji: '☀️', title: 'New question', body: "Today's question drops at 8am your time." },
  { emoji: '💬', title: 'Replies', body: 'When someone replies to your answer or DMs you.' },
  { emoji: '👀', title: 'Above you', body: 'When groups earning more than you are buzzing.' },
];

/** [N] Ask for push with reasons first. The app works either way. */
export default function Notifications() {
  const router = useRouter();
  const me = useMe();
  const refresh = useRefreshMe();
  const [pending, setPending] = useState(false);

  const next = async (ask: boolean) => {
    const db = getSupabase();
    const id = me.data?.profile.id;
    if (!db || !id) return;
    setPending(true);
    if (ask) await requestPushPermission();
    await db.from('profiles').update({ onboarding_step: SAVED_STEP.sawNotifications }).eq('id', id);
    await refresh();
    setPending(false);
    router.push('/onboarding/placed');
  };

  return (
    <StepScreen
      step="notifications"
      title="Know when your question drops."
      footer={
        <>
          <StepButton step="notifications" label="Turn on notifications" pending={pending} onPress={() => void next(true)} />
          <StepButton step="notifications" label="Not now" quiet disabled={pending} onPress={() => void next(false)} />
        </>
      }
    >
      <View style={{ gap: 12 }}>
        {REASONS.map((reason) => (
          <StickerCard key={reason.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Txt size={26}>{reason.emoji}</Txt>
            <View style={{ flex: 1, gap: 3 }}>
              <Txt size={16} weight={700} color={INK}>
                {reason.title}
              </Txt>
              <Txt size={14} lh={1.38} color="rgba(17,17,17,0.68)">
                {reason.body}
              </Txt>
            </View>
          </StickerCard>
        ))}
      </View>
    </StepScreen>
  );
}
