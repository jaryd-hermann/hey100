import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui/Txt';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';

type Icon = keyof typeof Ionicons.glyphMap;

/** Back chevron, centred title, optional right action. For pushed screens without the tab bar. */
export function BackHeader({ title, right }: { title?: string; right?: React.ReactNode }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  return (
    <View
      style={{
        paddingTop: insets.top + 4,
        paddingHorizontal: 12,
        paddingBottom: 6,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <Pressable
        onPress={() => router.back()}
        hitSlop={10}
        accessibilityLabel="Back"
        style={{ padding: 4, width: 44 }}
      >
        <Ionicons name="chevron-back" size={26} color={c.ink} />
      </Pressable>
      <Txt font="mono" size={16} weight={700} center style={{ flex: 1 }} numberOfLines={1}>
        {title ?? ''}
      </Txt>
      <View style={{ width: 44, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function Section({
  title,
  children,
  footer,
}: {
  title?: string;
  children: React.ReactNode;
  footer?: string;
}) {
  const { c } = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <Txt font="mono" size={11} weight={600} muted tracking={1} style={{ paddingHorizontal: 4 }}>
          {title.toUpperCase()}
        </Txt>
      ) : null}
      <View style={{ borderRadius: 18, backgroundColor: c.surface, overflow: 'hidden' }}>
        {items.map((child, i) => (
          <View key={i} style={i ? { borderTopWidth: 1, borderTopColor: c.line } : null}>
            {child}
          </View>
        ))}
      </View>
      {footer ? (
        <Txt size={12.5} muted lh={1.4} style={{ paddingHorizontal: 4 }}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

export function Row({
  icon,
  label,
  value,
  sub,
  danger,
  chevron = true,
  left,
  badge,
  onPress,
}: {
  icon?: Icon;
  label: string;
  badge?: React.ReactNode;
  value?: string | null;
  sub?: string | null;
  danger?: boolean;
  chevron?: boolean;
  left?: React.ReactNode;
  onPress?: () => void;
}) {
  const { c } = useTheme();
  const color = danger ? c.danger : c.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        minHeight: 52,
        paddingVertical: 10,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {left ?? (icon ? <Ionicons name={icon} size={19} color={color} /> : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt size={15.5} color={color} numberOfLines={1} style={{ flexShrink: 1 }}>
            {label}
          </Txt>
          {badge}
        </View>
        {sub ? (
          <Txt size={13} muted numberOfLines={2}>
            {sub}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt size={14} muted numberOfLines={1} style={{ maxWidth: '45%' }}>
          {value}
        </Txt>
      ) : null}
      {onPress && chevron && !danger ? (
        <Ionicons name="chevron-forward" size={16} color={c.muted} />
      ) : null}
    </Pressable>
  );
}

export function ToggleRow({
  icon,
  label,
  sub,
  value,
  onChange,
}: {
  icon?: Icon;
  label: string;
  sub?: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        minHeight: 52,
        paddingVertical: 10,
      }}
    >
      {icon ? <Ionicons name={icon} size={19} color={c.ink} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={15.5}>{label}</Txt>
        {sub ? (
          <Txt size={13} muted>
            {sub}
          </Txt>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: tc(htg.verified, 'bg') }}
        ios_backgroundColor={c.raised}
      />
    </View>
  );
}
