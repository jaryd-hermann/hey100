import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { logOut } from '@/features/account/accountActions';
import { useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { openLegal } from '@/lib/legal';
import { getSupabase } from '@/lib/supabase';

const INK = '#111111';
const TILTS = ['-1deg', '1deg', '-0.5deg'] as const;

const RULES = [
  { title: 'Verify revenue.', body: 'You only talk to founders at your level, in your category.' },
  { title: 'Answer to unlock.', body: "One question a day. Post your answer to read everyone else's. No lurking." },
  { title: 'Peek up.', body: 'Read what groups earning more than you are saying.' },
];

/** [O2] How htg.chat works, with the Terms (Apple 1.2) and AI consent (Apple 5.1.2) asks. */
export default function How() {
  const router = useRouter();
  const refresh = useRefreshMe();
  const [terms, setTerms] = useState(true);
  const [consent, setConsent] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cards = useRef(RULES.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    cards.forEach((v) => v.setValue(0));
    const run = Animated.stagger(
      120,
      cards.map((v, i) =>
        Animated.timing(v, {
          toValue: 1,
          duration: 380,
          delay: i === 0 ? 180 : 0,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ),
    );
    run.start();
    return () => run.stop();
  }, [cards]);

  const next = async () => {
    const db = getSupabase();
    if (!db) return;
    setPending(true);
    setError(null);
    const [a, b] = await Promise.all([db.rpc('accept_terms'), db.rpc('set_ai_consent', { p_consent: true })]);
    setPending(false);
    if (a.error || b.error) return setError("Couldn't save that. Try again.");
    await refresh();
    router.push('/onboarding/you');
  };

  return (
    <StepScreen
      step="how"
      onBack={() => void logOut()}
      title="How htg.chat works"
      footer={
        <>
          {error ? (
            <Txt size={13.5} color={INK} center>
              {error}
            </Txt>
          ) : null}
          <StepButton step="how" label="Continue" disabled={!terms || !consent} pending={pending} onPress={() => void next()} />
        </>
      }
    >
      <View style={{ gap: 14 }}>
        {RULES.map((rule, i) => {
          const v = cards[i];
          const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [22, 0] });
          const scale = v.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] });
          return (
            <Animated.View
              key={rule.title}
              style={{
                opacity: v,
                transform: [{ translateY }, { scale }, { rotate: TILTS[i] }],
              }}
            >
              <StickerCard style={{ flexDirection: 'row', gap: 14 }}>
                <Txt font="mono" size={26} weight={700} color={INK}>
                  {i + 1}
                </Txt>
                <View style={{ flex: 1, gap: 4 }}>
                  <Txt size={17} weight={700} color={INK}>
                    {rule.title}
                  </Txt>
                  <Txt size={15} lh={1.4} color={INK}>
                    {rule.body}
                  </Txt>
                </View>
              </StickerCard>
            </Animated.View>
          );
        })}
      </View>

      <View style={{ gap: 10, paddingTop: 4 }}>
        <Check checked={terms} onToggle={() => setTerms((v) => !v)}>
          I agree to the{' '}
          <Txt size={14} color={INK} weight={700} onPress={() => openLegal('terms')} style={{ textDecorationLine: 'underline' }}>
            Terms
          </Txt>
          . Zero tolerance for objectionable content or abusive people; reported content is removed and accounts banned.
        </Check>
        <Check checked={consent} onToggle={() => setConsent((v) => !v)}>
          Your answers are processed by AI (Anthropic, OpenAI) to pick daily questions and build TLDR. See the{' '}
          <Txt size={14} color={INK} weight={700} onPress={() => openLegal('privacy')} style={{ textDecorationLine: 'underline' }}>
            Privacy Policy
          </Txt>
          .
        </Check>
      </View>
    </StepScreen>
  );
}

function Check({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 7,
          borderWidth: 2,
          borderColor: INK,
          backgroundColor: checked ? INK : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 1,
        }}
      >
        {checked ? <Ionicons name="checkmark" size={16} color="#FFFF00" /> : null}
      </View>
      <Txt size={14} lh={1.42} color={INK} style={{ flex: 1 }}>
        {children}
      </Txt>
    </Pressable>
  );
}
