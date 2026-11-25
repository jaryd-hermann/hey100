import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Txt } from '@/components/ui/Txt';
import { fonts, radii } from '@/theme/tokens';

import { SOCIALS, toHandle, type Socials } from './socials';

const INK = '#111111';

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
                  backgroundColor: '#FFFFFF',
                  borderWidth: 2,
                  borderColor: '#00FF00',
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingLeft: 16,
                  paddingRight: 5,
                }}
              >
                {s.prefix ? (
                  <Txt size={15} color="rgba(17,17,17,0.45)">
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
                  placeholderTextColor="rgba(17,17,17,0.3)"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  keyboardType={s.id === 'substack' ? 'url' : 'default'}
                  returnKeyType="done"
                  maxLength={100}
                  accessibilityLabel={`${s.label} handle`}
                  style={{ flex: s.suffix ? 0 : 1, minWidth: 60, fontFamily: fonts.bodySemi, fontSize: 15, color: INK, paddingVertical: 0 }}
                />
                {s.suffix ? (
                  <Txt size={15} color="rgba(17,17,17,0.45)" style={{ flex: 1 }} numberOfLines={1}>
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
                    backgroundColor: '#00FF00',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Ionicons name="checkmark" size={20} color="#0020A1" />
                </Pressable>
              </View>
            );
          }
          const handle = value[s.id];
          return handle ? (
            <Chip key={s.id} label={`${s.label} · ${s.id === 'substack' ? handle : `@${handle}`}`} tone="verified" onPress={() => open(s.id)} />
          ) : (
            <Chip key={s.id} label={`+ ${s.label}`} tone={emptyTone} onPress={() => open(s.id)} />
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
