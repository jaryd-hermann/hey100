import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import {
  askError,
  askTldrStream,
  authorMrr,
  loadConversation,
  TLDR_KEY,
  useAskHistory,
  useTldrUsage,
  type AskResult,
  type Citation,
} from '@/features/tldr/api';
import { listStamp } from '@/lib/time';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const MUTED = '#8E968F';
type Turn = { question: string; result?: AskResult; error?: string; partial?: string };

/** [R10] Ask TLDR. Answers come only from answers you can read, with the founders cited. */
export default function AskTldr() {
  useTheme();
  const router = useRouter();
  const { q: initial } = useLocalSearchParams<{ q?: string }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const me = useMe();
  const usage = useTldrUsage();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const conversation = useRef<string | null>(null);
  const scroll = useRef<ScrollView>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useAskHistory(historyOpen);

  const limit = usage.data?.limit ?? null;
  const last = [...turns].reverse().find((t) => t.result)?.result;
  const left =
    limit == null ? null : (last?.asks_left ?? Math.max(0, limit - (usage.data?.used ?? 0)));

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setText('');
    setBusy(true);
    setTurns((t) => [...t, { question: q }]);
    try {
      const result = await askTldrStream(q, conversation.current, (partial) =>
        setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, partial } : x))),
      );
      conversation.current = result.conversation_id;
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, result } : x)));
      void queryClient.invalidateQueries({ queryKey: [...TLDR_KEY, 'usage'] });
      void queryClient.invalidateQueries({ queryKey: [...TLDR_KEY, 'history'] });
    } catch (e) {
      setTurns((t) =>
        t.map((x, i) =>
          i === t.length - 1 ? { ...x, error: askError(e instanceof Error ? e.message : null) } : x,
        ),
      );
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  const asked = useRef(false);
  useEffect(() => {
    if (initial && !asked.current) {
      asked.current = true;
      void ask(String(initial));
    }
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps

  const openConversation = async (id: string | null) => {
    setHistoryOpen(false);
    if (busy) return;
    conversation.current = id;
    if (!id) {
      setTurns([]);
      return;
    }
    try {
      const past = await loadConversation(id);
      setTurns(
        past.map((a) => ({
          question: a.question,
          result: {
            conversation_id: id,
            answer: a.answer ?? '',
            citations: a.citations,
            suggestions: a.suggestions,
            asks_left: null,
          },
        })),
      );
      setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 80);
    } catch {
      setTurns([{ question: '', error: 'Couldn\u2019t load that chat.' }]);
    }
  };

  const groupId = me.data?.primary_group_id;

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}
    >
      <View
        style={{
          paddingTop: insets.top + 6,
          paddingHorizontal: 12,
          paddingBottom: 8,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={tc('#E8ECE7', 'fg')} />
        </Pressable>
        <Txt size={15} weight={600} style={{ flex: 1 }}>
          Ask
        </Txt>
        <View
          style={{
            height: 26,
            paddingHorizontal: 10,
            borderRadius: 13,
            backgroundColor: tc('#171A18', 'bg'),
            justifyContent: 'center',
          }}
        >
          <Txt size={11.5} weight={600} color={tc('#A9B0A9', 'fg')}>
            {left == null ? 'Unlimited' : `${left} of ${limit} left`}
          </Txt>
        </View>
        <Pressable
          onPress={() => setHistoryOpen(true)}
          accessibilityLabel="Past chats"
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            backgroundColor: tc('#171A18', 'bg'),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="time-outline" size={18} color={tc('#E8ECE7', 'fg')} />
        </Pressable>
      </View>

      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        keyboardDismissMode="interactive"
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 20 }}
      >
        {!turns.length ? (
          <View style={{ gap: 12, marginTop: 20 }}>
            <Txt font="mono" size={20} weight={500} lh={1.25}>
              Ask anything. Answers come from founders you can read, cited.
            </Txt>
            <Txt size={13.5} color={tc(MUTED, 'fg')} lh={1.45}>
              Your group&rsquo;s answers count once you&rsquo;ve answered that day. Groups above you
              show up as a Peek suggestion.
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {[
                'How do people price annual plans?',
                'What reduced churn?',
                'Which channels stopped working?',
              ].map((s) => (
                <Suggestion key={s} label={s} onPress={() => void ask(s)} />
              ))}
            </View>
          </View>
        ) : null}

        {turns.map((t, i) => (
          <View key={i} style={{ gap: 12 }}>
            <View
              style={{
                display: t.question ? 'flex' : 'none',
                alignSelf: 'flex-end',
                maxWidth: '82%',
                paddingHorizontal: 13,
                paddingVertical: 10,
                borderRadius: 18,
                borderBottomRightRadius: 6,
                backgroundColor: tc(htg.yours, 'bg'),
              }}
            >
              <Txt size={14} lh={1.4} color={onYours()}>
                {t.question}
              </Txt>
            </View>
            {t.error ? (
              <Txt size={14} color={tc('#FF6B6B', 'fg')}>
                {t.error}
              </Txt>
            ) : !t.result && t.partial ? (
              <Txt size={14.5} lh={1.5}>
                {t.partial}
              </Txt>
            ) : !t.result ? (
              <ActivityIndicator color={tc(MUTED, 'fg')} style={{ alignSelf: 'flex-start' }} />
            ) : (
              <View style={{ gap: 10 }}>
                <Txt size={14.5} lh={1.5}>
                  {t.result.answer}
                </Txt>
                {t.result.citations.length ? (
                  <>
                    <Txt font="mono" size={10.5} weight={600} tracking={1} color={tc(MUTED, 'fg')}>
                      FROM
                    </Txt>
                    {t.result.citations.map((c) => (
                      <CitationCard
                        key={c.message_id}
                        c={c}
                        onPress={() =>
                          router.push(
                            c.question_date
                              ? {
                                  pathname: '/group/[id]/day/[date]',
                                  params: { id: c.group_id, date: c.question_date },
                                }
                              : {
                                  pathname: '/group/[id]',
                                  params: { id: c.group_id },
                                },
                          )
                        }
                      />
                    ))}
                  </>
                ) : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {t.result.suggestions.map((s, k) =>
                    s.kind === 'ask_group' ? (
                      groupId ? (
                        <Suggestion
                          key={k}
                          label="Ask my group this"
                          onPress={() =>
                            router.push({
                              pathname: '/group/[id]/ask',
                              params: { id: groupId, prefill: s.text },
                            })
                          }
                        />
                      ) : null
                    ) : (
                      <Suggestion
                        key={k}
                        label={`Peek ${s.label}`}
                        onPress={() =>
                          router.push({ pathname: '/group/[id]', params: { id: s.group_id } })
                        }
                      />
                    ),
                  )}
                </View>
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 10, paddingTop: 6 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            minHeight: 52,
            paddingLeft: 16,
            paddingRight: 6,
            borderRadius: 26,
            backgroundColor: tc('#171A18', 'bg'),
            borderWidth: 1,
            borderColor: tc('rgba(232,236,231,0.16)', 'line'),
          }}
        >
          <TextInput
            autoFocus={!initial}
            value={text}
            onChangeText={setText}
            placeholder={turns.length ? 'Ask a follow-up…' : 'Ask anything…'}
            placeholderTextColor={tc(MUTED, 'fg')}
            returnKeyType="send"
            onSubmitEditing={() => void ask(text)}
            multiline
            submitBehavior="submit"
            style={{
              flex: 1,
              color: tc('#E8ECE7', 'fg'),
              fontSize: 15,
              lineHeight: 20,
              paddingTop: 14,
              paddingBottom: 14,
              maxHeight: 120,
            }}
          />
          <Pressable
            onPress={() => void ask(text)}
            disabled={!text.trim() || busy}
            accessibilityLabel="Ask"
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
          >
            <Glyph
              source={text.trim() && !busy ? glyphs.sendSolid : glyphs.send}
              size={36}
              color={text.trim() && !busy ? tc('#FFFFFF', 'fg') : tc('#5E655F', 'fg')}
            />
          </Pressable>
        </View>
      </View>

      <Sheet visible={historyOpen} onClose={() => setHistoryOpen(false)}>
        <View style={{ gap: 12 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Txt font="mono" size={20} weight={500} tracking={-0.6}>
              Past chats
            </Txt>
            <Pressable
              onPress={() => void openConversation(null)}
              style={{
                height: 32,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: tc('#FFFFFF', 'bg'),
                justifyContent: 'center',
              }}
            >
              <Txt size={13} weight={700} color={tc('#111', 'fg')}>
                New chat
              </Txt>
            </Pressable>
          </View>
          {history.isLoading ? (
            <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginVertical: 20 }} />
          ) : !history.data?.length ? (
            <Txt size={14} color={tc(MUTED, 'fg')} style={{ marginVertical: 12 }}>
              Your questions to TLDR show up here.
            </Txt>
          ) : (
            <View
              style={{ borderRadius: 16, backgroundColor: tc('#0E100F', 'bg'), overflow: 'hidden' }}
            >
              {history.data.map((c, i) => (
                <Pressable
                  key={c.id}
                  onPress={() => void openConversation(c.id)}
                  style={({ pressed }) => ({
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    gap: 3,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: tc('rgba(232,236,231,0.08)', 'line'),
                    backgroundColor:
                      c.id === conversation.current
                        ? tc('rgba(255,255,255,0.06)', 'bg')
                        : pressed
                          ? tc('rgba(255,255,255,0.04)', 'bg')
                          : 'transparent',
                  })}
                >
                  <Txt size={14.5} weight={600} numberOfLines={1}>
                    {c.title || 'Untitled'}
                  </Txt>
                  <Txt size={12} color={tc(MUTED, 'fg')}>
                    {listStamp(c.created_at)} · {c.asks} {c.asks === 1 ? 'question' : 'questions'}
                  </Txt>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </Sheet>
    </KeyboardAvoidingView>
  );
}

function Suggestion({ label, onPress }: { label: string; onPress: () => void }) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        height: 32,
        paddingHorizontal: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: tc('rgba(232,236,231,0.22)', 'line'),
        justifyContent: 'center',
      }}
    >
      <Txt size={12.5} weight={600}>
        {label}
      </Txt>
    </Pressable>
  );
}

function CitationCard({ c, onPress }: { c: Citation; onPress: () => void }) {
  useTheme();
  const mrr = authorMrr(c.author);
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        gap: 10,
        padding: 12,
        borderRadius: 14,
        backgroundColor: tc('#171A18', 'bg'),
        borderWidth: 1,
        borderColor: tc('rgba(232,236,231,0.1)', 'line'),
      }}
    >
      <Avatar name={c.author?.name} path={c.author?.avatar_path} seed={c.author?.id} size={28} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt size={12.5} weight={600}>
            {c.author?.name?.split(' ')[0] ?? 'Member'}
          </Txt>
          {mrr ? (
            <Txt font="mono" size={11} weight={600} color={tc('#C6F24E', 'fg')}>
              {mrr}
            </Txt>
          ) : null}
          <Txt
            size={11}
            color={tc(MUTED, 'fg')}
            numberOfLines={1}
            style={{ flexShrink: 1, marginLeft: 'auto' }}
          >
            {c.label}
          </Txt>
        </View>
        <Txt size={13.5} lh={1.4} color={tc('#C9CEC8', 'fg')}>
          {`\u201C${c.excerpt}\u201D`}
        </Txt>
      </View>
    </Pressable>
  );
}
