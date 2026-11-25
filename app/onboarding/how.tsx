import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { confirmDeleteAccount, logOut } from '@/features/account/accountActions';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen, StickerCard } from '@/features/onboarding/StepScreen';
import { openLegal } from '@/lib/legal';
import { getSupabase } from '@/lib/supabase';

const INK = '#111111';

const RULES = [
  { title: 'Verify revenue.', body: 'You only talk to founders at your level, in your category.' },
  { title: 'Answer to unlock.', body: "One question a day. Post your answer to read everyone else's. No lurking." },
  { title: 'Peek up.', body: 'Read what groups earning more than you are saying.' },
];

/** [O2] How it works, with the Terms (Apple 1.2) and AI consent (Apple 5.1.2) asks. */
export default function How() {
  const router = useRouter();
  const me = useMe();
  const refresh = useRefreshMe();
  const [terms, setTerms] = useState(Boolean(me.data?.profile.terms_accepted_at));
  const [consent, setConsent] = useState(Boolean(me.data?.profile.ai_consent_at));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      title="How it works"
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
        {RULES.map((rule, i) => (
          <StickerCard key={rule.title} style={{ flexDirection: 'row', gap: 14, transform: [{ rotate: `${[-1, 1, -0.5][i]}deg` }] }}>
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
        ))}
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

      <Txt size={12.5} color={INK} center style={{ opacity: 0.55, paddingTop: 6 }}>
        <Txt size={12.5} color={INK} onPress={() => void logOut()}>
          Log out
        </Txt>
        {'  ·  '}
        <Txt size={12.5} color={INK} onPress={confirmDeleteAccount}>
          Delete account
        </Txt>
      </Txt>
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
