import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { ImageSource } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { captureEvent } from '@/lib/analytics';
import { ThemeOverride } from '@/theme/ThemeProvider';
import { radii, shift } from '@/theme/tokens';

import { AnimatedTitle } from './AnimatedTitle';
import { inkOn, STEP_COLOR, STEP_ROUTE, STEPS, type StepId } from './steps';

/** Inputs on a bright step sit on white so they read; on dark ones they keep the app chrome. */
function paletteFor(bg: string) {
  const ink = inkOn(bg);
  const light = ink === '#111111';
  if (bg === shift.dark) return { ink, light, c: {} };
  return {
    ink,
    light,
    c: {
      bg,
      surface: light ? '#FFFFFF' : 'rgba(255,255,255,0.14)',
      raised: light ? 'rgba(17,17,17,0.08)' : 'rgba(255,255,255,0.2)',
      ink,
      muted: light ? 'rgba(17,17,17,0.62)' : 'rgba(255,255,255,0.72)',
      line: light ? 'rgba(17,17,17,0.22)' : 'rgba(255,255,255,0.3)',
      accentText: ink,
      danger: light ? '#C3170B' : '#FFD2CC',
    },
  };
}

/** Full-bleed onboarding step: back + progress, title, body and a pinned CTA. */
export function StepScreen({
  step,
  title,
  subtitle,
  children,
  footer,
  back = true,
  onBack,
  avoidKeyboardFooter = true,
}: {
  step: StepId;
  title: React.ReactNode;
  subtitle?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  back?: boolean;
  /** Used when there is no screen to go back to, e.g. the first step. */
  onBack?: () => void;
  /** When false, the footer stays pinned at the bottom behind the keyboard while typing. */
  avoidKeyboardFooter?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const index = STEPS.indexOf(step);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => captureEvent('onboarding_step_viewed', { step, index }), [step, index]);
  useEffect(() => {
    if (avoidKeyboardFooter || Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [avoidKeyboardFooter]);
  // After a relaunch the stack starts mid-onboarding; walking back keeps How it
  // works (and its Delete account link) reachable from every step.
  const fallback =
    onBack ?? (index > 0 ? () => router.replace(STEP_ROUTE[STEPS[index - 1]]) : undefined);
  const canBack = back && (router.canGoBack() || !!fallback);
  const bg = STEP_COLOR[step];
  const { ink, light, c } = paletteFor(bg);

  const headerAndBody = (
    <>
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 20, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 36 }}>
          {canBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              onPress={() => (router.canGoBack() ? router.back() : fallback?.())}
              style={{ width: 28, height: 36, justifyContent: 'center' }}
            >
              <Ionicons name="chevron-back" size={26} color={ink} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
            {STEPS.map((id, i) => (
              <View
                key={id}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: ink,
                  opacity: i <= index ? 1 : 0.2,
                }}
              />
            ))}
          </View>
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: 24,
          gap: 20,
        }}
      >
        <View style={{ gap: 10 }}>
          {typeof title === 'string' ? (
            <AnimatedTitle text={title} color={ink} />
          ) : (
            title
          )}
          {subtitle ? (
            <Txt size={15.5} lh={1.45} color={ink} style={{ opacity: 0.75 }}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        {children}
      </ScrollView>
    </>
  );

  const footerNode =
    footer && !(Platform.OS === 'android' && !avoidKeyboardFooter && keyboardOpen) ? (
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 10,
          paddingBottom: insets.bottom + 12,
          gap: 10,
        }}
      >
        {footer}
      </View>
    ) : null;

  return (
    <ThemeOverride c={c} isDark={!light}>
      <StatusBar style={light ? 'dark' : 'light'} />
      {avoidKeyboardFooter ? (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: bg }}>
          {headerAndBody}
          {footerNode}
        </KeyboardAvoidingView>
      ) : (
        <View style={{ flex: 1, backgroundColor: bg }}>
          <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            {headerAndBody}
          </KeyboardAvoidingView>
          {footerNode}
        </View>
      )}
    </ThemeOverride>
  );
}

/** The big pill every step ends with. Black on bright steps, white on dark ones. */
export function StepButton({
  step,
  label,
  onPress,
  disabled,
  pending,
  quiet,
  icon,
}: {
  step: StepId;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  pending?: boolean;
  /** Text-only secondary action, e.g. "Not now". */
  quiet?: boolean;
  /** Pixel glyph before the label, tinted to the label colour. */
  icon?: ImageSource;
}) {
  const ink = inkOn(STEP_COLOR[step]);
  const fill = quiet ? 'transparent' : ink;
  const text = quiet ? ink : ink === '#111111' ? '#FFFFFF' : '#111111';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!pending }}
      disabled={disabled || pending}
      onPressIn={() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})}
      onPress={onPress}
      style={({ pressed }) => ({
        height: quiet ? 44 : 56,
        borderRadius: radii.pill,
        backgroundColor: fill,
        flexDirection: 'row',
        gap: 10,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.35 : pressed || pending ? 0.75 : 1,
      })}
    >
      {icon && !pending ? <Glyph source={icon} size={20} color={text} /> : null}
      <Txt size={16} weight={700} color={text}>
        {pending ? 'One sec…' : label}
      </Txt>
    </Pressable>
  );
}

/** White card with a hard ink outline, used for rule cards, reasons and options. */
export function StickerCard({
  children,
  onPress,
  selected,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  selected?: boolean;
  style?: object;
}) {
  const body = (
    <View
      style={[
        {
          backgroundColor: selected ? '#00FF00' : '#FFFFFF',
          borderRadius: 18,
          borderWidth: 2,
          borderColor: '#111111',
          padding: 16,
          shadowColor: '#111111',
          shadowOpacity: 1,
          shadowRadius: 0,
          shadowOffset: { width: 0, height: 4 },
        },
        style,
      ]}
    >
      {children}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      {body}
    </Pressable>
  );
}
