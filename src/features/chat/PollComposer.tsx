import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { blockedPhrase } from '@/lib/contentFilter';
import { captureEvent } from '@/lib/analytics';
import { htg } from '@/theme/tokens';

import type { NewPoll } from './polls';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

export const MAX_POLL_OPTIONS = 12;

const ENDS: { label: string; hours: number }[] = [
  { label: '1 hour', hours: 1 },
  { label: '1 day', hours: 24 },
  { label: '3 days', hours: 72 },
  { label: '1 week', hours: 168 },
];

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Throws an Error whose message is ready to show. */
  onSubmit: (poll: NewPoll) => Promise<void>;
};

/** Create poll (D45): question, up to 12 options, and the four settings. Group chats only. */
export function PollComposer({ visible, onClose, onSubmit }: Props) {
  useTheme();
  const insets = useSafeAreaInsets();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [allowAddOptions, setAllowAddOptions] = useState(false);
  const [hideVoters, setHideVoters] = useState(false);
  const [endHours, setEndHours] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<(TextInput | null)[]>([]);
  const questionRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!visible) return;
    setQuestion('');
    setOptions(['', '']);
    setAllowMultiple(false);
    setAllowAddOptions(false);
    setHideVoters(false);
    setEndHours(null);
    setError(null);
  }, [visible]);

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const distinct = new Set(filled.map((o) => o.toLowerCase())).size;
  const ready = question.trim().length > 0 && distinct >= 2 && !sending;

  const setOption = (i: number, value: string) => {
    setError(null);
    setOptions((prev) => {
      const next = prev.map((o, j) => (j === i ? value : o));
      // Keep exactly one empty row at the end, like WhatsApp.
      while (next.length > 2 && !next[next.length - 1].trim() && !next[next.length - 2].trim())
        next.pop();
      if (next[next.length - 1].trim() && next.length < MAX_POLL_OPTIONS) next.push('');
      return next;
    });
  };

  const removeOption = (i: number) =>
    setOptions((prev) => {
      const next = prev.filter((_, j) => j !== i);
      while (next.length < 2) next.push('');
      if (next[next.length - 1].trim() && next.length < MAX_POLL_OPTIONS) next.push('');
      return next;
    });

  const send = async () => {
    if (!ready) return;
    if ([question, ...filled].some((t) => blockedPhrase(t))) {
      setError('That poll has words we don\u2019t allow here.');
      return;
    }
    if (distinct !== filled.length) {
      setError('Each option needs to be different.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      await onSubmit({
        question: question.trim(),
        options: filled,
        allowMultiple,
        allowAddOptions,
        hideVoters,
        endsAt: endHours ? new Date(Date.now() + endHours * 3600_000) : null,
      });
      captureEvent('poll_created', {
        options: filled.length,
        allow_multiple: allowMultiple,
        allow_add_options: allowAddOptions,
        hide_voters: hideVoters,
        ends_hours: endHours,
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Not sent. Check your connection.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      onShow={() => questionRef.current?.focus()}
    >
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingTop: 16,
            paddingBottom: 8,
          }}
        >
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
          <Txt
            size={17}
            weight={700}
            color={tc('#FFFFFF', 'fg')}
            center
            style={{ flex: 1, marginRight: 24 }}
          >
            Create poll
          </Txt>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 120,
            gap: 22,
          }}
        >
          <View style={{ gap: 8 }}>
            <Label>QUESTION</Label>
            <TextInput
              ref={questionRef}
              value={question}
              onChangeText={(v) => {
                setQuestion(v);
                setError(null);
              }}
              placeholder="Ask question"
              placeholderTextColor={tc('#5E655F', 'fg')}
              maxLength={300}
              multiline
              style={{ ...field(), minHeight: 50 }}
            />
          </View>

          <View style={{ gap: 8 }}>
            <Label>OPTIONS</Label>
            {options.map((o, i) => {
              const removable = o.trim().length > 0 && options.length > 2;
              return (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    ref={(r) => {
                      inputs.current[i] = r;
                    }}
                    value={o}
                    onChangeText={(v) => setOption(i, v)}
                    placeholder={i < 2 ? `Option ${i + 1}` : 'Add option'}
                    placeholderTextColor={tc('#5E655F', 'fg')}
                    maxLength={100}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => inputs.current[i + 1]?.focus()}
                    style={{ ...field(), flex: 1 }}
                  />
                  {removable ? (
                    <Pressable
                      onPress={() => removeOption(i)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove option ${i + 1}`}
                    >
                      <Ionicons
                        name="remove-circle-outline"
                        size={22}
                        color={tc('#8E968F', 'fg')}
                      />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
            {options.length >= MAX_POLL_OPTIONS ? (
              <Txt size={12.5} muted>
                Up to {MAX_POLL_OPTIONS} options.
              </Txt>
            ) : null}
          </View>

          <View
            style={{ borderRadius: 14, backgroundColor: tc('#171A18', 'bg'), overflow: 'hidden' }}
          >
            <Toggle
              label="Allow multiple answers"
              value={allowMultiple}
              onChange={setAllowMultiple}
            />
            <Toggle
              label="Allow others to add options"
              value={allowAddOptions}
              onChange={setAllowAddOptions}
              divider
            />
            <Toggle
              label="Hide voter names"
              hint="Everyone sees the counts, nobody sees who voted for what. Not even you."
              value={hideVoters}
              onChange={setHideVoters}
              divider
            />
            <Toggle
              label="Set end time"
              value={endHours !== null}
              onChange={(on) => setEndHours(on ? 24 : null)}
              divider
            />
            {endHours !== null ? (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 8,
                  paddingHorizontal: 16,
                  paddingBottom: 14,
                }}
              >
                {ENDS.map((e) => {
                  const on = e.hours === endHours;
                  return (
                    <Pressable
                      key={e.hours}
                      onPress={() => setEndHours(e.hours)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      style={{
                        paddingHorizontal: 14,
                        height: 32,
                        borderRadius: 16,
                        justifyContent: 'center',
                        backgroundColor: on ? tc(htg.yours, 'bg') : tc('#232825', 'bg'),
                      }}
                    >
                      <Txt
                        size={13.5}
                        weight={600}
                        color={on ? onYours() : tc('#FFFFFF', 'fg')}
                      >
                        {e.label}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          {error ? (
            <Txt size={13} color={tc('#FF6B61', 'fg')}>
              {error}
            </Txt>
          ) : null}
        </ScrollView>

        <Pressable
          onPress={() => void send()}
          disabled={!ready}
          accessibilityRole="button"
          accessibilityLabel="Send poll"
          style={{
            position: 'absolute',
            right: 20,
            bottom: Math.max(insets.bottom, 16) + 8,
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: ready ? tc(htg.yours, 'bg') : tc('#232825', 'bg'),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {sending ? (
            <ActivityIndicator color={onYours()} />
          ) : (
            <Glyph
              source={glyphs.sendSolid}
              size={30}
              color={ready ? onYours() : tc('#5E655F', 'fg')}
            />
          )}
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const field = () =>
  ({
    color: tc('#FFFFFF', 'fg'),
    fontSize: 16,
    backgroundColor: tc('#171A18', 'bg'),
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tc('rgba(232,236,231,0.11)', 'line'),
    paddingHorizontal: 14,
    paddingVertical: 13,
  }) as const;

function Label({ children }: { children: string }) {
  useTheme();
  return (
    <Txt font="mono" size={11} weight={700} color={tc('#8E968F', 'fg')} tracking={1}>
      {children}
    </Txt>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
  divider,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  divider?: boolean;
}) {
  useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderTopWidth: divider ? 1 : 0,
        borderTopColor: tc('rgba(232,236,231,0.08)', 'line'),
      }}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Txt size={15.5} color={tc('#FFFFFF', 'fg')}>
          {label}
        </Txt>
        {hint && value ? (
          <Txt size={12.5} muted lh={1.35}>
            {hint}
          </Txt>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: tc(htg.verified, 'bg') }}
        ios_backgroundColor={tc('#232825', 'bg')}
      />
    </View>
  );
}
