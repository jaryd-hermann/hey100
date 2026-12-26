import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, TextInput, View } from 'react-native';

import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { useToast } from '@/components/ui/Toast';
import { captureEvent } from '@/lib/analytics';
import { blockedPhrase } from '@/lib/contentFilter';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

import {
  addPollOption,
  closePoll,
  fetchPoll,
  pollEndsText,
  pollError,
  votePoll,
  withVotes,
  type Poll,
} from './polls';
import { tc } from '@/theme/color';

type Props = {
  poll: Poll;
  question: string;
  mine: boolean;
  /** Long-press anywhere on the poll opens the message menu (report, block, delete). */
  onLongPress?: () => void;
};

/** A poll inside a chat bubble (D45). Results update live via the group channel. */
export function PollCard({ poll, question, mine, onLongPress }: Props) {
  const { isDark } = useTheme();
  const toast = useToast();
  const [local, setLocal] = useState(poll);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    // A newer server copy (realtime refresh) wins unless a vote is still in flight.
    if (seq.current === 0) setLocal(poll);
  }, [poll]);

  useEffect(() => {
    if (local.closed || !local.ends_at) return;
    const ms = new Date(local.ends_at).getTime() - Date.now();
    if (ms > 24 * 3600_000) return;
    const t = setTimeout(() => tick((n) => n + 1), Math.max(1000, Math.min(ms + 500, 60_000)));
    return () => clearTimeout(t);
  });

  const lightMine = mine && !isDark;
  const ink = lightMine ? '#FFFFFF' : mine ? '#111111' : tc('#FFFFFF', 'fg');
  const sub = lightMine ? 'rgba(255,255,255,0.78)' : mine ? '#555555' : tc('#8E968F', 'fg');
  const track = lightMine
    ? 'rgba(255,255,255,0.2)'
    : mine
      ? 'rgba(0,0,0,0.08)'
      : tc('rgba(255,255,255,0.08)', 'bg');
  const fill = lightMine ? '#FFFFFF' : mine ? '#111111' : tc(htg.verified, 'fg');
  const ended = pollEndsText(local) === 'Final results';
  const canVote = local.can_vote && !ended;
  const leader = Math.max(0, ...local.options.map((o) => o.votes));

  const vote = (optionId: string) => {
    if (!canVote) {
      if (!local.can_vote && !ended) toast(pollError('cannot_vote'));
      return;
    }
    const has = local.my_votes.includes(optionId);
    const next = local.allow_multiple
      ? has
        ? local.my_votes.filter((id) => id !== optionId)
        : [...local.my_votes, optionId]
      : has
        ? []
        : [optionId];
    const previous = local;
    setLocal(withVotes(local, next));
    const mySeq = ++seq.current;
    votePoll(local.poll_id, next)
      .then((fresh) => {
        if (mySeq === seq.current) setLocal(fresh);
      })
      .catch((e: Error) => {
        if (mySeq === seq.current) setLocal(previous);
        toast(pollError(e.message));
      })
      .finally(() => {
        if (mySeq === seq.current) seq.current = 0;
      });
    captureEvent('poll_voted', { multiple: local.allow_multiple, cleared: next.length === 0 });
  };

  const refetch = async () => {
    const fresh = await fetchPoll(local.message_id).catch(() => null);
    if (fresh) setLocal(fresh);
  };

  const submitOption = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    if (blockedPhrase(body)) {
      toast(pollError('blocked_content'));
      return;
    }
    setBusy(true);
    try {
      await addPollOption(local.poll_id, body);
      setDraft('');
      setAdding(false);
      await refetch();
    } catch (e) {
      toast(pollError((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const end = () =>
    Alert.alert('End this poll?', 'Nobody can vote after it ends. Results stay visible.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End poll',
        style: 'destructive',
        onPress: () =>
          void closePoll(local.poll_id)
            .then(refetch)
            .catch((e: Error) => toast(pollError(e.message))),
      },
    ]);

  const ends = pollEndsText(local);

  return (
    <View style={{ gap: 10, minWidth: 230 }}>
      <View style={{ gap: 4 }}>
        <Txt size={16} weight={700} color={ink} lh={1.3}>
          {question}
        </Txt>
        <Txt font="mono" size={10.5} weight={700} color={sub} tracking={0.8}>
          {ended ? 'POLL ENDED' : local.allow_multiple ? 'SELECT ONE OR MORE' : 'SELECT ONE'}
        </Txt>
      </View>

      <View style={{ gap: 12 }}>
        {local.options.map((o) => {
          const chosen = local.my_votes.includes(o.id);
          const share = local.voters_total ? o.votes / local.voters_total : 0;
          const winning = ended && o.votes > 0 && o.votes === leader;
          return (
            <Pressable
              key={o.id}
              onPress={() => vote(o.id)}
              onLongPress={onLongPress}
              disabled={!canVote && local.can_vote}
              accessibilityRole={local.allow_multiple ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: chosen, disabled: !canVote }}
              accessibilityLabel={`${o.body}, ${o.votes} vote${o.votes === 1 ? '' : 's'}`}
              style={{ gap: 6 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {canVote ? (
                  <Ionicons
                    name={
                      chosen
                        ? local.allow_multiple
                          ? 'checkbox'
                          : 'checkmark-circle'
                        : local.allow_multiple
                          ? 'square-outline'
                          : 'ellipse-outline'
                    }
                    size={22}
                    color={chosen ? fill : sub}
                  />
                ) : null}
                <Txt
                  size={15}
                  weight={chosen || winning ? 700 : 400}
                  color={ink}
                  style={{ flex: 1 }}
                >
                  {o.body}
                  {winning ? '  \u{1F3C6}' : ''}
                </Txt>
                {o.voters?.length ? (
                  <AvatarStack
                    people={o.voters.slice(0, 3)}
                    size={18}
                    ring={lightMine ? '#2E5CFF' : mine ? '#FFFFFF' : tc('#232825', 'bg')}
                    ringWidth={1.5}
                  />
                ) : null}
                <Txt
                  font="mono"
                  size={13}
                  weight={700}
                  color={ink}
                  style={{ minWidth: 18, textAlign: 'right' }}
                >
                  {o.votes}
                </Txt>
              </View>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: track,
                  marginLeft: canVote ? 32 : 0,
                }}
              >
                <View
                  style={{
                    width: `${Math.round(share * 100)}%`,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: fill,
                  }}
                />
              </View>
            </Pressable>
          );
        })}
      </View>

      {local.can_add_option && !ended ? (
        adding ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="New option"
              placeholderTextColor={sub}
              maxLength={100}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => void submitOption()}
              style={{
                flex: 1,
                color: ink,
                fontSize: 15,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: 10,
                backgroundColor: track,
              }}
            />
            {busy ? (
              <ActivityIndicator color={ink} />
            ) : (
              <Pressable
                onPress={() => void submitOption()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Add option"
              >
                <Ionicons name="checkmark" size={22} color={ink} />
              </Pressable>
            )}
            <Pressable
              onPress={() => setAdding(false)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Ionicons name="close" size={20} color={sub} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => setAdding(true)}
            hitSlop={6}
            accessibilityRole="button"
            style={{ alignSelf: 'flex-start' }}
          >
            <Txt size={14} weight={600} color={lightMine ? '#FFFFFF' : mine ? '#111111' : tc(htg.yours, 'fg')}>
              + Add option
            </Txt>
          </Pressable>
        )
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Txt size={12.5} color={sub} style={{ flex: 1 }}>
          {local.voters_total} voted
          {ends ? ` \u00b7 ${ends}` : ''}
          {local.hide_voters ? ' \u00b7 Voters hidden' : ''}
        </Txt>
        {local.can_close && !ended ? (
          <Pressable onPress={end} hitSlop={8} accessibilityRole="button">
            <Txt size={12.5} weight={700} color={sub}>
              End poll
            </Txt>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
