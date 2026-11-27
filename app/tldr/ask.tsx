import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { askError, askTldr, authorMrr, TLDR_KEY, useTldrUsage, type AskResult, type Citation } from '@/features/tldr/api';
import { htg } from '@/theme/tokens';

const MUTED = '#8E968F';
type Turn = { question: string; result?: AskResult; error?: string };

/** [R10] Ask TLDR. Answers come only from answers you can read, with the founders cited. */
export default function AskTldr() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const me = useMe();
  const usage = useTldrUsage();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const conversation = useRef<string | null>(null);
  const scroll = useRef<ScrollView>(null);

  const limit = usage.data?.limit ?? null;
  const last = [...turns].reverse().find((t) => t.result)?.result;
  const left = limit == null ? null : last?.asks_left ?? Math.max(0, limit - (usage.data?.used ?? 0));

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setText('');
    setBusy(true);
    setTurns((t) => [...t, { question: q }]);
    try {
      const result = await askTldr(q, conversation.current);
      conversation.current = result.conversation_id;
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, result } : x)));
      void queryClient.invalidateQueries({ queryKey: [...TLDR_KEY, 'usage'] });
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: askError(e instanceof Error ? e.message : null) } : x)));
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  const groupId = me.data?.primary_group_id;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#0E100F' }}>
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 12, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back" style={{ padding: 4 }}>
          <Ionicons name="chevron-back" size={26} color="#E8ECE7" />
        </Pressable>
        <Txt size={15} weight={600} style={{ flex: 1 }}>
          Ask
        </Txt>
        <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: '#171A18', justifyContent: 'center' }}>
          <Txt size={11.5} weight={600} color="#A9B0A9">
            {left == null ? 'Unlimited' : `${left} of ${limit} left`}
          </Txt>
        </View>
      </View>

      <ScrollView ref={scroll} style={{ flex: 1 }} keyboardDismissMode="interactive" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 20 }}>
        {!turns.length ? (
          <View style={{ gap: 12, marginTop: 20 }}>
            <Txt font="mono" size={20} weight={500} lh={1.25}>
              Ask anything. Answers come from founders you can read, cited.
            </Txt>
            <Txt size={13.5} color={MUTED} lh={1.45}>
              Your group&rsquo;s answers count once you&rsquo;ve answered that day. Groups above you show up as a Peek suggestion.
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {['How do people price annual plans?', 'What reduced churn?', 'Which channels stopped working?'].map((s) => (
                <Suggestion key={s} label={s} onPress={() => void ask(s)} />
              ))}
            </View>
          </View>
        ) : null}

        {turns.map((t, i) => (
          <View key={i} style={{ gap: 12 }}>
            <View style={{ alignSelf: 'flex-end', maxWidth: '82%', paddingHorizontal: 13, paddingVertical: 10, borderRadius: 18, borderBottomRightRadius: 6, backgroundColor: htg.yours }}>
              <Txt size={14} lh={1.4} color="#111">
                {t.question}
              </Txt>
            </View>
            {t.error ? (
              <Txt size={14} color="#FF6B6B">
                {t.error}
              </Txt>
            ) : !t.result ? (
              <ActivityIndicator color={MUTED} style={{ alignSelf: 'flex-start' }} />
            ) : (
              <View style={{ gap: 10 }}>
                <Txt size={14.5} lh={1.5}>
                  {t.result.answer}
                </Txt>
                {t.result.citations.length ? (
                  <>
                    <Txt font="mono" size={10.5} weight={600} tracking={1} color={MUTED}>
                      FROM
                    </Txt>
                    {t.result.citations.map((c) => (
                      <CitationCard key={c.message_id} c={c} onPress={() => router.push({ pathname: '/group/[id]/thread/[messageId]', params: { id: c.group_id, messageId: c.message_id } })} />
                    ))}
                  </>
                ) : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {t.result.suggestions.map((s, k) =>
                    s.kind === 'ask_group' ? (
                      groupId ? (
                        <Suggestion key={k} label="Ask my group this" onPress={() => router.push({ pathname: '/group/[id]/ask', params: { id: groupId, prefill: s.text } })} />
                      ) : null
                    ) : (
                      <Suggestion key={k} label={`Peek ${s.label}`} onPress={() => router.push({ pathname: '/group/[id]', params: { id: s.group_id } })} />
                    ),
                  )}
                </View>
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 10, paddingTop: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingLeft: 16, paddingRight: 6, borderRadius: 26, backgroundColor: '#171A18', borderWidth: 1, borderColor: 'rgba(232,236,231,0.16)' }}>
          <TextInput
            autoFocus
            value={text}
            onChangeText={setText}
            placeholder={turns.length ? 'Ask a follow-up…' : 'Ask anything…'}
            placeholderTextColor={MUTED}
            returnKeyType="send"
            onSubmitEditing={() => void ask(text)}
            style={{ flex: 1, color: '#E8ECE7', fontSize: 15, paddingVertical: 12 }}
          />
          <Pressable
            onPress={() => void ask(text)}
            disabled={!text.trim() || busy}
            accessibilityLabel="Ask"
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
          >
            <Glyph source={text.trim() && !busy ? glyphs.sendSolid : glyphs.send} size={36} color={text.trim() && !busy ? '#FFFFFF' : '#5E655F'} />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function Suggestion({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(232,236,231,0.22)', justifyContent: 'center' }}>
      <Txt size={12.5} weight={600}>
        {label}
      </Txt>
    </Pressable>
  );
}

function CitationCard({ c, onPress }: { c: Citation; onPress: () => void }) {
  const mrr = authorMrr(c.author);
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#171A18', borderWidth: 1, borderColor: 'rgba(232,236,231,0.1)' }}>
      <Avatar name={c.author?.name} path={c.author?.avatar_path} seed={c.author?.id} size={28} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt size={12.5} weight={600}>
            {c.author?.name?.split(' ')[0] ?? 'Member'}
          </Txt>
          {mrr ? (
            <Txt font="mono" size={11} weight={600} color="#C6F24E">
              {mrr}
            </Txt>
          ) : null}
          <Txt size={11} color={MUTED} numberOfLines={1} style={{ flexShrink: 1, marginLeft: 'auto' }}>
            {c.label}
          </Txt>
        </View>
        <Txt size={13.5} lh={1.4} color="#C9CEC8">
          {`\u201C${c.excerpt}\u201D`}
        </Txt>
      </View>
    </Pressable>
  );
}
