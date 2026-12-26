import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Txt';
import { useTheme } from '@/theme/ThemeProvider';

import { DEV_ORANGE } from './api';
import { tc } from '@/theme/color';

export function DevPill() {
  useTheme();
  return (
    <View
      style={{
        backgroundColor: DEV_ORANGE,
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
      }}
    >
      <Txt font="mono" size={10} weight={700} color={tc('#111', 'fg')}>
        DEV
      </Txt>
    </View>
  );
}

export function DevWarning({ children }: { children: string }) {
  useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 10,
        padding: 14,
        borderRadius: 16,
        backgroundColor: tc('rgba(255,90,31,0.12)', 'bg'),
        borderWidth: 1,
        borderColor: tc('rgba(255,90,31,0.45)', 'line'),
      }}
    >
      <Ionicons name="warning-outline" size={18} color={DEV_ORANGE} />
      <Txt size={13.5} lh={1.4} color={tc('#FFB69A', 'fg')} style={{ flex: 1 }}>
        {children}
      </Txt>
    </View>
  );
}

export function DevLabel({ children }: { children: string }) {
  return (
    <Txt font="mono" size={11} weight={600} muted tracking={1} style={{ paddingHorizontal: 4 }}>
      {children.toUpperCase()}
    </Txt>
  );
}

/** A chip that runs an async action, shows a spinner while it runs, and reports the result. */
export function ActionChip({
  label,
  icon,
  onRun,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onRun: () => Promise<void>;
}) {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <Pressable
      disabled={busy}
      onPress={() => {
        setBusy(true);
        void onRun().finally(() => setBusy(false));
      }}
      style={({ pressed }) => ({
        height: 36,
        paddingHorizontal: 14,
        borderRadius: 18,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: c.surface,
        borderWidth: 1,
        borderColor: c.line,
        opacity: pressed || busy ? 0.6 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={c.ink} />
      ) : icon ? (
        <Ionicons name={icon} size={15} color={c.ink} />
      ) : null}
      <Txt size={13} weight={600}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function Stepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const { c } = useTheme();
  const btn = (delta: number, icon: 'remove' | 'add') => (
    <Pressable
      onPress={() => onChange(Math.max(min, Math.min(max, value + delta)))}
      hitSlop={6}
      style={{
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: c.raised,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: (delta < 0 ? value <= min : value >= max) ? 0.35 : 1,
      }}
    >
      <Ionicons name={icon} size={16} color={c.ink} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {btn(-1, 'remove')}
      <Txt font="mono" size={15} weight={700} style={{ minWidth: 24, textAlign: 'center' }}>
        {String(value)}
      </Txt>
      {btn(1, 'add')}
    </View>
  );
}
