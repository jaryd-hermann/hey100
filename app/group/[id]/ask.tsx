import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, TextInput, View } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import {
  MAX_QUESTION,
  questionError,
  queueKey,
  submitQuestion,
  useQueue,
  voteQuestion,
  withdrawQuestion,
  type Queue,
  type QueueItem,
} from '@/features/questions/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { blockedPhrase } from '@/lib/contentFilter';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';

function closesIn(closesAt: string, now: number): string {
  const ms = Math.max(new Date(closesAt).getTime() - now, 0);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** [R7] Ask the group tomorrow: submit one question a day, vote on the rest. */
export default function AskScreen() {
  const { id, prefill } = useLocalSearchParams<{ id: string; prefill?: string }>();
  const groupId = String(id);
  const router = useRouter();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const queue = useQueue(groupId);
  const q = queue.data;

  const [text, setText] = useState(prefill ? String(prefill).slice(0, 200) : '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const trimmed = text.trim().replace(/\s+/g, ' ');
  const canSend = trimmed.length >= 5 && trimmed.length <= MAX_QUESTION && !sending;
  const asked = !!q?.my_candidate_id;

  const refresh = () => queryClient.invalidateQueries({ queryKey: queueKey(groupId) });

  const submit = async () => {
    if (!canSend) return;
    if (blockedPhrase(trimmed)) {
      setError(questionError('blocked_content'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await submitQuestion(groupId, trimmed);
      setText('');
      await refresh();
      toast('Asked. Your group can vote until midnight.');
    } catch (e) {
      setError(questionError(e instanceof Error ? e.message : null));
    } finally {
      setSending(false);
    }
  };

  const vote = async (item: QueueItem) => {
    const key = queueKey(groupId);
    const before = queryClient.getQueryData<Queue>(key);
    queryClient.setQueryData<Queue>(key, (old) =>
      old
        ? {
            ...old,
            items: old.items.map((i) =>
              i.id === item.id
                ? { ...i, voted: !i.voted, votes: Number(i.votes) + (i.voted ? -1 : 1) }
                : i,
            ),
          }
        : old,
    );
    try {
      await voteQuestion(item.id);
    } catch (e) {
      queryClient.setQueryData(key, before);
      toast(questionError(e instanceof Error ? e.message : null));
    }
    void refresh();
  };

  const longPress = (item: QueueItem) => {
    if (item.mine) {
      Alert.alert('Withdraw your question?', 'You can ask a different one today.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: () =>
            void withdrawQuestion(item.id)
              .then(refresh)
              .catch(() => toast(questionError(null))),
        },
      ]);
    } else if (item.source === 'member') {
      setReporting(item.id);
    }
  };

  return (
    <View style={{ backgroundColor: c.surface }}>
      <ScrollView
        style={{ flexGrow: 0 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 18, paddingBottom: 18, gap: 18 }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <View style={{ flex: 1, gap: 4 }}>
            <Txt font="mono" size={22} weight={700} tracking={-0.6}>
              Ask the group tomorrow
            </Txt>
            <Txt size={13.5} muted lh={1.35}>
              Top vote at midnight becomes tomorrow&rsquo;s question.
              {q ? ` Closes in ${closesIn(q.closes_at, now)}.` : ''}
            </Txt>
          </View>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={24} color={c.ink} />
          </Pressable>
        </View>

        {!q ? (
          <View style={{ paddingVertical: 40, alignItems: 'center' }}>
            {queue.isError ? (
              <Txt muted>Couldn&rsquo;t load the queue.</Txt>
            ) : (
              <ActivityIndicator color={c.muted} />
            )}
          </View>
        ) : (
          <>
            {asked ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 14,
                  borderRadius: 16,
                  backgroundColor: c.raised,
                }}
              >
                <Ionicons name="checkmark-circle" size={20} color={tc(htg.verified, 'fg')} />
                <Txt size={14} lh={1.35} style={{ flex: 1 }}>
                  You&rsquo;ve asked today. Vote on the rest, and ask again tomorrow.
                </Txt>
              </View>
            ) : q.can_submit ? (
              <View style={{ gap: 8 }}>
                <View
                  style={{
                    borderRadius: 16,
                    backgroundColor: c.raised,
                    borderWidth: 1.5,
                    borderColor: text ? tc(htg.yours, 'line') : c.line,
                    padding: 14,
                    gap: 10,
                  }}
                >
                  <TextInput
                    value={text}
                    onChangeText={(v) => {
                      setText(v);
                      if (error) setError(null);
                    }}
                    placeholder="What do you want to ask everyone?"
                    placeholderTextColor={c.muted}
                    multiline
                    maxLength={MAX_QUESTION}
                    style={{
                      color: c.ink,
                      fontSize: 16,
                      lineHeight: 21,
                      minHeight: 64,
                      maxHeight: 120,
                    }}
                  />
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Txt font="mono" size={12} muted>
                      {text.length} / {MAX_QUESTION}
                    </Txt>
                    <Pressable
                      onPress={() => void submit()}
                      disabled={!canSend}
                      accessibilityRole="button"
                      style={{
                        height: 34,
                        paddingHorizontal: 16,
                        borderRadius: 17,
                        backgroundColor: canSend ? tc(htg.yours, 'bg') : tc('#3C3C3B', 'bg'),
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {sending ? (
                        <ActivityIndicator color={onYours(htg.yoursInk)} />
                      ) : (
                        <Txt
                          size={14}
                          weight={700}
                          color={canSend ? onYours(htg.yoursInk) : tc('#8E968F', 'fg')}
                        >
                          Submit
                        </Txt>
                      )}
                    </Pressable>
                  </View>
                </View>
                {error ? (
                  <Txt size={13} color={c.danger}>
                    {error}
                  </Txt>
                ) : (
                  <Txt size={12.5} muted>
                    One question a day. Questions asking for exact revenue get removed.
                  </Txt>
                )}
              </View>
            ) : null}

            <View style={{ gap: 8 }}>
              <Txt font="mono" size={11} weight={600} muted tracking={1}>
                IN THE QUEUE · VOTE
              </Txt>
              {q.items.length === 0 ? (
                <Txt size={14} muted style={{ paddingVertical: 12 }}>
                  Nothing yet. Ask the first question for tomorrow.
                </Txt>
              ) : (
                q.items.map((item) => (
                  <QueueRow
                    key={item.id}
                    item={item}
                    onVote={() => void vote(item)}
                    onLongPress={() => longPress(item)}
                  />
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
      <ReportSheet
        target={reporting ? { type: 'question', id: reporting } : null}
        onClose={() => setReporting(null)}
      />
    </View>
  );
}

function QueueRow({
  item,
  onVote,
  onLongPress,
}: {
  item: QueueItem;
  onVote: () => void;
  onLongPress: () => void;
}) {
  const { c } = useTheme();
  const who = item.mine
    ? 'You'
    : item.source === 'ai'
      ? 'Suggested'
      : item.source === 'admin'
        ? 'htg.chat'
        : (item.author_name ?? 'A member');
  const byline = item.carried ? `${who} · from yesterday` : who;
  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={350}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 16,
        backgroundColor: c.raised,
      }}
    >
      <Pressable
        onPress={onVote}
        disabled={item.mine}
        accessibilityRole="button"
        accessibilityLabel={item.voted ? 'Remove vote' : 'Vote'}
        accessibilityState={{ selected: item.voted, disabled: item.mine }}
        hitSlop={6}
        style={{
          width: 46,
          paddingVertical: 7,
          borderRadius: 12,
          alignItems: 'center',
          backgroundColor: item.voted ? tc(htg.yours, 'bg') : tc('#232825', 'bg'),
          opacity: item.mine ? 0.6 : 1,
        }}
      >
        <Ionicons
          name="caret-up"
          size={14}
          color={item.voted ? onYours(htg.yoursInk) : tc('#FFFFFF', 'fg')}
        />
        <Txt
          font="mono"
          size={14}
          weight={700}
          color={item.voted ? onYours(htg.yoursInk) : tc('#FFFFFF', 'fg')}
        >
          {item.votes}
        </Txt>
      </Pressable>
      <View style={{ flex: 1, gap: 3 }}>
        <Txt size={15} weight={500} lh={1.3}>
          {item.text}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {item.source === 'ai' ? <Ionicons name="sparkles" size={11} color={c.muted} /> : null}
          <Txt
            size={12.5}
            weight={item.mine ? 700 : 500}
            color={item.mine ? tc(htg.yours, 'fg') : c.muted}
          >
            {byline}
          </Txt>
        </View>
      </View>
    </Pressable>
  );
}
