import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, TextInput, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Avatar } from '@/components/ui/Avatar';
import { Field } from '@/components/ui/Field';
import { LaserOutline } from '@/components/ui/LaserOutline';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { checkInviteCode, type Inviter } from '@/features/invites/pendingInvite';
import { formatMrr } from '@/features/revenue/api';
import { openLegal } from '@/lib/legal';
import { ThemeOverride } from '@/theme/ThemeProvider';
import { fonts, radii } from '@/theme/tokens';

import {
  emailLooksOk,
  passwordLooksOk,
  signIn,
  SignInError,
  signInWithPassword,
  signUpWithPassword,
  type SignInOutcome,
} from './signIn';

const INK = '#111111';
const APPLE = require('../../../assets/images/glyphs/apple-white.svg');

/** The sheet is white, so inputs inside it take a light palette. */
const LIGHT = {
  bg: '#FFFFFF',
  surface: '#F2F3EF',
  raised: '#E6E9E2',
  ink: INK,
  muted: '#5B625C',
  line: 'rgba(17,17,17,0.16)',
  accentText: INK,
  danger: '#D5342A',
};

type Mode = 'choose' | 'sign-up' | 'log-in';
/** Code entry first; `auth` is the sign-in options, with the inviter on top once a code checks out. */
type Step = 'code' | 'checking' | 'auth';

const firstName = (name: string | null | undefined) =>
  (name ?? '').trim().split(/\s+/)[0] || 'your inviter';
const memberSince = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : null;

/** Pulls an htg.chat invite code out of a raw code, invite URL, or shared invite text. */
function extractInviteCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;
  const fromUrl = text.match(/htg\.chat\/i\/([A-Z0-9-]{4,20})/i);
  if (fromUrl) return fromUrl[1].toUpperCase();
  const personal = text.match(/\b(HTG-[A-Z2-9]{4}-[A-Z2-9]{2,4})\b/i);
  if (personal) return personal[1].toUpperCase();
  if (/^DEMOHTG$/i.test(text)) return 'DEMOHTG';
  return null;
}

export function SignInSheet({
  visible,
  onClose,
  onSignedIn,
  notice,
  initialCode,
  onNoCode,
}: {
  visible: boolean;
  onClose: () => void;
  onSignedIn: (outcome: Extract<SignInOutcome, { status: 'signed-in' }>) => void;
  /** Shown on the code step, e.g. after a sign-up without a code was turned away. */
  notice?: string | null;
  /** From an invite link. */
  initialCode?: string;
  onNoCode?: () => void;
}) {
  const [step, setStep] = useState<Step>('code');
  const [code, setCode] = useState(initialCode ?? '');
  const codeRef = useRef(code);
  codeRef.current = code;
  const [codeError, setCodeError] = useState<string | null>(null);
  const [inviter, setInviter] = useState<{
    inviter: Inviter;
    credits: number;
    mayEarn: boolean;
  } | null>(null);
  const [mode, setMode] = useState<Mode>('choose');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const run = async (attempt: () => Promise<SignInOutcome>) => {
    setPending(true);
    setError(null);
    try {
      const outcome = await attempt();
      if (outcome.status === 'signed-in') onSignedIn(outcome);
      else if (outcome.status === 'unavailable')
        setError('Sign-in is not configured in this build.');
    } catch (caught) {
      setError(caught instanceof SignInError ? caught.message : 'Sign-in failed. Try again.');
    } finally {
      setPending(false);
    }
  };

  const autoChecked = useRef(false);

  const submitCode = async (override?: string, { silent = false }: { silent?: boolean } = {}) => {
    const candidate = (override ?? code).trim().toUpperCase();
    if (!candidate) return setCodeError('Enter your invite code.');
    setCode(candidate);
    setCodeError(null);
    setStep('checking');
    const status = await checkInviteCode(candidate).catch(() => ({ valid: false as const }));
    if (status.valid) {
      setInviter({
        inviter: status.inviter,
        credits: status.credits,
        mayEarn: status.may_earn === true,
      });
      setStep('auth');
    } else {
      if (!silent) setCodeError('That code isn\u2019t valid. Check it and try again.');
      setStep('code');
    }
  };

  // Auto-apply a universal-link code or a code copied from htg.chat/i/<code> on the web.
  useEffect(() => {
    if (!visible) {
      autoChecked.current = false;
      return;
    }
    if (autoChecked.current || step !== 'code') return;
    autoChecked.current = true;

    const fromLink = extractInviteCode(initialCode);
    if (fromLink) {
      void submitCode(fromLink);
      return;
    }
    if (codeRef.current.trim()) return;

    let cancelled = false;
    // Wait until the modal finishes presenting so an iOS paste prompt never conflicts
    // with the sheet presentation or steals focus from the input.
    const timer = setTimeout(() => {
      if (cancelled || codeRef.current.trim()) return;
      void Clipboard.hasStringAsync()
        .then((has) => (has && !cancelled ? Clipboard.getStringAsync() : ''))
        .then((text) => {
          if (cancelled || codeRef.current.trim()) return;
          const detected = extractInviteCode(text);
          if (detected) void submitCode(detected, { silent: true });
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visible, initialCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const alreadyMember = () => {
    setInviter(null);
    setError(null);
    setStep('auth');
  };

  const submitEmail = () => {
    if (!emailLooksOk(email)) return setError('Enter a real email address.');
    if (!passwordLooksOk(password)) return setError('Password needs at least 6 characters.');
    void run(() =>
      mode === 'sign-up'
        ? signUpWithPassword(email, password)
        : signInWithPassword(email, password),
    );
  };

  return (
    <Sheet
      visible={visible}
      onClose={pending ? () => {} : onClose}
      onClosed={() => {
        setStep('code');
        setCodeError(null);
        setMode('choose');
        setError(null);
        setPassword('');
      }}
      light
    >
      <ThemeOverride c={LIGHT} isDark={false}>
        <View style={{ gap: 10, paddingBottom: 6 }}>
          {step === 'code' ? (
            <View style={{ gap: 12 }}>
              <Txt
                font="mono"
                size={22}
                weight={500}
                color={INK}
                tracking={-0.9}
                style={{ paddingTop: 6 }}
              >
                Enter your invite code
              </Txt>
              {notice ? (
                <View style={{ backgroundColor: '#FFF6C2', borderRadius: 12, padding: 12 }}>
                  <Txt size={13.5} color={INK} lh={1.4}>
                    {notice}
                  </Txt>
                </View>
              ) : (
                <Txt size={14} color={LIGHT.muted} lh={1.4}>
                  htg.chat is invite-only. Use the code a founder shared with you.
                </Txt>
              )}
              <TextInput
                value={code}
                onChangeText={(v) => {
                  setCode(v);
                  setCodeError(null);
                }}
                placeholder="CODE"
                placeholderTextColor="#B9BDB5"
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                returnKeyType="go"
                onSubmitEditing={() => void submitCode()}
                accessibilityLabel="Invite code"
                style={{
                  height: 72,
                  borderRadius: 18,
                  borderWidth: 2,
                  borderColor: codeError ? LIGHT.danger : INK,
                  backgroundColor: LIGHT.surface,
                  textAlign: 'center',
                  fontFamily: fonts.monoSemi,
                  fontSize: 28,
                  letterSpacing: 4,
                  color: INK,
                }}
              />
              {codeError ? (
                <Txt size={13} color={LIGHT.danger} center>
                  {codeError}
                </Txt>
              ) : null}
              <LaserOutline color="#00FF00" radius={27} active={Boolean(code.trim())}>
                <PillButton
                  dark
                  label="Access htg.chat"
                  icon={<Glyph source={glyphs.unlock} size={19} color="#FFFFFF" />}
                  disabled={!code.trim()}
                  onPress={() => void submitCode()}
                />
              </LaserOutline>
              <PillButton label={'Login, I\u2019m already a member'} onPress={alreadyMember} />
              {onNoCode ? (
                <Txt
                  size={14}
                  weight={600}
                  color={LIGHT.muted}
                  center
                  accessibilityRole="button"
                  onPress={onNoCode}
                  style={{ padding: 8, paddingTop: 0 }}
                >
                  I don&rsquo;t have a code
                </Txt>
              ) : null}
            </View>
          ) : step === 'checking' ? (
            <View style={{ alignItems: 'center', gap: 14, paddingVertical: 48 }}>
              <ActivityIndicator size="large" color={INK} />
              <Txt font="mono" size={15} weight={500} color={INK}>
                Checking {code.trim()}…
              </Txt>
            </View>
          ) : (
            <>
              {inviter && mode === 'choose' ? (
                <InviterCard
                  inviter={inviter.inviter}
                  credits={inviter.credits}
                  mayEarn={inviter.mayEarn}
                  onAlreadyMember={alreadyMember}
                />
              ) : (
                <Txt
                  font="mono"
                  size={22}
                  weight={500}
                  color={INK}
                  tracking={-0.9}
                  style={{ paddingTop: 6, paddingBottom: 4 }}
                >
                  {mode === 'log-in'
                    ? 'Log in with email'
                    : mode === 'sign-up'
                      ? 'Sign up with email'
                      : 'Sign in to htg.chat'}
                </Txt>
              )}

              {mode === 'choose' ? (
                <>
                  {Platform.OS === 'ios' ? (
                    <PillButton
                      dark
                      label="Continue with Apple"
                      icon={<Image source={APPLE} style={{ width: 18, height: 18 }} />}
                      disabled={pending}
                      onPress={() => void run(() => signIn('Apple'))}
                    />
                  ) : null}
                  <PillButton
                    label="Continue with Google"
                    icon={<Ionicons name="logo-google" size={18} color={INK} />}
                    disabled={pending}
                    onPress={() => void run(() => signIn('Google'))}
                  />
                  <PillButton
                    label="Continue with GitHub"
                    icon={<Ionicons name="logo-github" size={19} color={INK} />}
                    disabled={pending}
                    onPress={() => void run(() => signIn('GitHub'))}
                  />
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 4,
                    }}
                  >
                    <View style={{ flex: 1, height: 1, backgroundColor: LIGHT.line }} />
                    <Txt size={12.5} color={LIGHT.muted}>
                      or
                    </Txt>
                    <View style={{ flex: 1, height: 1, backgroundColor: LIGHT.line }} />
                  </View>
                  <PillButton
                    label="Continue with email"
                    icon={<Ionicons name="mail-outline" size={18} color={INK} />}
                    disabled={pending}
                    onPress={() => {
                      setError(null);
                      setMode('sign-up');
                    }}
                  />
                </>
              ) : (
                <View style={{ gap: 10 }}>
                  <Field
                    label="Email"
                    value={email}
                    onChangeText={(value) => {
                      setEmail(value);
                      setError(null);
                    }}
                    placeholder="you@yourapp.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                    editable={!pending}
                  />
                  <Field
                    label="Password"
                    value={password}
                    onChangeText={(value) => {
                      setPassword(value);
                      setError(null);
                    }}
                    placeholder={mode === 'sign-up' ? 'At least 6 characters' : 'Your password'}
                    secureTextEntry
                    revealable
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete={mode === 'sign-up' ? 'new-password' : 'password'}
                    textContentType={mode === 'sign-up' ? 'newPassword' : 'password'}
                    editable={!pending}
                    onSubmitEditing={submitEmail}
                  />
                  <PillButton
                    dark
                    label={pending ? 'One sec…' : mode === 'sign-up' ? 'Create account' : 'Log in'}
                    disabled={pending}
                    onPress={submitEmail}
                  />
                  <Txt
                    size={14}
                    weight={600}
                    color={INK}
                    center
                    accessibilityRole="button"
                    onPress={() => {
                      setError(null);
                      setMode(mode === 'sign-up' ? 'log-in' : 'sign-up');
                    }}
                    style={{ padding: 8 }}
                  >
                    {mode === 'sign-up' ? 'I already have an account' : 'Create a new account'}
                  </Txt>
                </View>
              )}

              {error ? (
                <Txt size={13} color={LIGHT.danger} center>
                  {error}
                </Txt>
              ) : null}
            </>
          )}

          {step === 'code' ? null : (
            <Txt size={11.5} color={LIGHT.muted} center lh={1.45} style={{ paddingTop: 4 }}>
              By continuing you agree to the{' '}
              <Txt
                size={11.5}
                color={LIGHT.muted}
                accessibilityRole="link"
                onPress={() => openLegal('terms')}
                style={{ textDecorationLine: 'underline' }}
              >
                Terms
              </Txt>{' '}
              and{' '}
              <Txt
                size={11.5}
                color={LIGHT.muted}
                accessibilityRole="link"
                onPress={() => openLegal('privacy')}
                style={{ textDecorationLine: 'underline' }}
              >
                Privacy Policy
              </Txt>
              .
            </Txt>
          )}
        </View>
      </ThemeOverride>
    </Sheet>
  );
}

/** Who invited you, from `invite_code_status`. Never exact MRR unless they share it. */
function InviterCard({
  inviter,
  credits,
  mayEarn,
  onAlreadyMember,
}: {
  inviter: Inviter;
  credits: number;
  /** [B5] Legal disclosure (D48): shown whenever the server says so, flag or not. */
  mayEarn: boolean;
  onAlreadyMember: () => void;
}) {
  const since = memberSince(inviter.member_since);
  const revenue =
    inviter.exact_mrr_cents != null ? formatMrr(inviter.exact_mrr_cents) : inviter.band_label;
  return (
    <View style={{ gap: 12, paddingTop: 6, paddingBottom: 4 }}>
      <Txt font="mono" size={21} weight={500} color={INK} tracking={-0.8} lh={1.25}>
        You and {firstName(inviter.name)} will each get {credits} free peeks when you join
      </Txt>
      <View
        style={{
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
          padding: 14,
          borderRadius: 18,
          borderWidth: 2,
          borderColor: INK,
          backgroundColor: LIGHT.surface,
        }}
      >
        <Avatar
          name={inviter.name}
          path={inviter.avatar_path}
          seed={inviter.id}
          size={52}
          ring={INK}
        />
        <View style={{ flex: 1, gap: 3 }}>
          <Txt size={16} weight={700} color={INK} numberOfLines={1}>
            {inviter.name || 'A founder'}
          </Txt>
          {inviter.product_name ? (
            <Txt size={13} color={LIGHT.muted} numberOfLines={1}>
              building {inviter.product_name}
            </Txt>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {inviter.verified ? (
              <View
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 7,
                  backgroundColor: '#00FF00',
                }}
              >
                <Txt font="mono" size={9.5} weight={700} color="#0020A1">
                  ✓ VERIFIED
                </Txt>
              </View>
            ) : null}
            {revenue ? (
              <Txt font="mono" size={12.5} weight={700} color={INK}>
                {revenue} MRR
              </Txt>
            ) : null}
          </View>
          <Txt size={12} color={LIGHT.muted} numberOfLines={1}>
            {[inviter.group_label, since ? `member since ${since}` : null]
              .filter(Boolean)
              .join(' · ')}
          </Txt>
        </View>
      </View>
      {mayEarn ? (
        <Txt size={12} color={LIGHT.muted} center>
          {inviter.name?.trim() ? firstName(inviter.name) : 'Your inviter'} may earn a referral
          reward.
        </Txt>
      ) : null}
      <Txt
        size={13.5}
        weight={600}
        color={INK}
        center
        accessibilityRole="button"
        onPress={onAlreadyMember}
        style={{ padding: 4 }}
      >
        Login, I&rsquo;m already a member
      </Txt>
    </View>
  );
}

export function PillButton({
  label,
  icon,
  dark = false,
  disabled,
  onPress,
}: {
  label: string;
  icon?: React.ReactNode;
  dark?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        height: 54,
        borderRadius: radii.pill,
        backgroundColor: dark ? INK : '#FFFFFF',
        borderWidth: dark ? 0 : 2,
        borderColor: INK,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      {icon}
      <Txt size={15.5} weight={700} color={dark ? '#FFFFFF' : INK}>
        {label}
      </Txt>
    </Pressable>
  );
}
