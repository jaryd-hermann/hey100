import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui/Txt';
import { AccountMenuButton } from '@/features/account/AccountMenuButton';
import { ThemeOverride } from '@/theme/ThemeProvider';
import { radii, shift } from '@/theme/tokens';

import { inkOn, STEP_COLOR, STEPS, type StepId } from './steps';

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

/** Full-bleed onboarding step: progress, back, account menu, title, body and a pinned CTA. */
export function StepScreen({
  step,
  title,
  subtitle,
  children,
  footer,
  back = true,
}: {
  step: StepId;
  title: React.ReactNode;
  subtitle?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  back?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const bg = STEP_COLOR[step];
  const { ink, light, c } = paletteFor(bg);
  const index = STEPS.indexOf(step);

  return (
    <ThemeOverride c={c} isDark={!light}>
      <StatusBar style={light ? 'dark' : 'light'} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: bg }}>
        <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 20, gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 4 }}>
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
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 36 }}>
            {back && router.canGoBack() ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                hitSlop={12}
                onPress={() => router.back()}
                style={{ width: 36, height: 36, justifyContent: 'center' }}
              >
                <Ionicons name="chevron-back" size={26} color={ink} />
              </Pressable>
            ) : (
              <View style={{ width: 36 }} />
            )}
            <AccountMenuButton color={ink} />
          </View>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 20 }}
        >
          <View style={{ gap: 10 }}>
            {typeof title === 'string' ? (
              <Txt font="mono" size={30} weight={500} color={ink} tracking={-1.4} lh={1.12}>
                {title}
              </Txt>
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

        {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12, gap: 10 }}>{footer}</View> : null}
      </KeyboardAvoidingView>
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
}: {
  step: StepId;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  pending?: boolean;
  /** Text-only secondary action, e.g. "Not now". */
  quiet?: boolean;
}) {
  const ink = inkOn(STEP_COLOR[step]);
  const fill = quiet ? 'transparent' : ink;
  const text = quiet ? ink : STEP_COLOR[step] === shift.dark ? '#111111' : STEP_COLOR[step];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!pending }}
      disabled={disabled || pending}
      onPress={onPress}
      style={({ pressed }) => ({
        height: quiet ? 44 : 56,
        borderRadius: radii.pill,
        backgroundColor: fill,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.35 : pressed || pending ? 0.75 : 1,
      })}
    >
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
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      {body}
    </Pressable>
  );
}
