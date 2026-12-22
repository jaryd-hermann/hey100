import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Chip } from '@/components/ui/Chip';
import { Txt } from '@/components/ui/Txt';
import { useTheme } from '@/theme/ThemeProvider';
import { fonts, radii } from '@/theme/tokens';

import { SOCIALS, toHandle, type Socials } from './socials';
import { tc } from '@/theme/color';

const INK = '#111111';

const LOGO: Record<string, keyof typeof Ionicons.glyphMap> = {
  instagram: 'logo-instagram',
  x: 'logo-x',
  tiktok: 'logo-tiktok',
  linkedin: 'logo-linkedin',
};

/** Platform mark. Ionicons has no Substack, so that one is its SVG. */
export function SocialIcon({
  id,
  size = 16,
  color = tc(INK, 'bg'),
}: {
  id: string;
  size?: number;
  color?: string;
}) {
  if (id === 'substack') {
    return (
      <Svg width={size * 0.85} height={size * 0.85} viewBox="0 0 24 24">
        <Path
          fill={color}
          d="M22.539 8.242H1.46V5.406h21.08v2.836zM1.46 10.812V24L12 18.11 22.54 24V10.812H1.46zM22.54 0H1.46v2.836h21.08V0z"
        />
      </Svg>
    );
  }
  const name = LOGO[id];
  return name ? <Ionicons name={name} size={size} color={color} /> : null;
}

/** Socials as chips. Tapping one opens it in place as `instagram.com/[handle]`. */
export function SocialChips({
  value,
  onChange,
  emptyTone = 'white',
}: {
  value: Socials;
  onChange: (next: Socials) => void;
  emptyTone?: 'white' | 'default';
}) {
  const { c } = useTheme();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const open = (id: string) => {
    setEditing(id);
    setDraft(value[id] ?? '');
  };

  const commit = () => {
    if (!editing) return;
    const handle = toHandle(editing, draft);
    const next = { ...value };
    if (handle) next[editing] = handle;
    else delete next[editing];
    onChange(next);
    setEditing(null);
  };

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SOCIALS.map((s) => {
          if (s.id === editing) {
            return (
              <View
                key={s.id}
                style={{
                  flexBasis: '100%',
                  height: 44,
                  borderRadius: radii.pill,
                  backgroundColor: tc('#FFFFFF', 'bg'),
                  borderWidth: 2,
                  borderColor: tc('#00FF00', 'line'),
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingLeft: 14,
                  paddingRight: 5,
                }}
              >
                <View style={{ marginRight: 8 }}>
                  <SocialIcon id={s.id} size={18} />
                </View>
                {s.prefix ? (
                  <Txt size={15} color={tc('rgba(17,17,17,0.45)', 'fg')}>
                    {s.prefix}
                  </Txt>
                ) : null}
                <TextInput
                  autoFocus
                  value={draft}
                  onChangeText={setDraft}
                  onSubmitEditing={commit}
                  onBlur={commit}
                  placeholder={s.id === 'substack' ? 'yourname' : 'handle'}
                  placeholderTextColor={tc('rgba(17,17,17,0.3)', 'fg')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  keyboardType={s.id === 'substack' ? 'url' : 'default'}
                  returnKeyType="done"
                  maxLength={100}
                  accessibilityLabel={`${s.label} handle`}
                  style={{
                    flex: s.suffix ? 0 : 1,
                    minWidth: 60,
                    fontFamily: fonts.bodySemi,
                    fontSize: 15,
                    color: tc(INK, 'fg'),
                    paddingVertical: 0,
                  }}
                />
                {s.suffix ? (
                  <Txt
                    size={15}
                    color={tc('rgba(17,17,17,0.45)', 'fg')}
                    style={{ flex: 1 }}
                    numberOfLines={1}
                  >
                    {s.suffix}
                  </Txt>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Save ${s.label}`}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    commit();
                  }}
                  style={({ pressed }) => ({
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: tc('#00FF00', 'bg'),
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Ionicons name="checkmark" size={20} color={tc('#0020A1', 'fg')} />
                </Pressable>
              </View>
            );
          }
          const handle = value[s.id];
          return handle ? (
            <Chip
              key={s.id}
              left={<SocialIcon id={s.id} />}
              label={s.id === 'substack' ? handle : `@${handle}`}
              tone="verified"
              onPress={() => open(s.id)}
            />
          ) : (
            <Chip
              key={s.id}
              left={<SocialIcon id={s.id} color={emptyTone === 'white' ? tc(INK, 'fg') : c.ink} />}
              label={`+ ${s.label}`}
              tone={emptyTone}
              onPress={() => open(s.id)}
            />
          );
        })}
      </View>
      {editing ? (
        <Txt size={12.5} muted>
          Just your handle, not the whole link. Clear it to remove.
        </Txt>
      ) : null}
    </View>
  );
}
