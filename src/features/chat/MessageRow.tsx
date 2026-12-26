import { Ionicons } from '@expo/vector-icons';
import React, { memo } from 'react';
import { Pressable, View } from 'react-native';

import { Crown } from '@/components/brand/Crown';
import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

import { useMyBookmarks, type ChatMessage } from './api';
import { MediaGrid } from './MediaView';
import { PollCard } from './PollCard';
import { tc } from '@/theme/color';

const MUTED = '#8E968F';

export type MessageRowProps = {
  message: ChatMessage;
  mine: boolean;
  myId: string | null;
  highlighted?: boolean;
  /** Thread views don't link to themselves. */
  showReplies?: boolean;
  onLongPress?: (message: ChatMessage) => void;
  /** Tap the bubble, e.g. to open its thread from a question page. */
  onPress?: (message: ChatMessage) => void;
  onPressAuthor?: (authorId: string) => void;
  onPressReplies?: (message: ChatMessage) => void;
  /** Tap the quote to jump to the quoted message. */
  onPressQuote?: (message: ChatMessage) => void;
  /** Tap "replied in thread" to open the thread. */
  onPressThread?: (message: ChatMessage) => void;
  onReact?: (message: ChatMessage, emoji: string) => void;
  /** Peek Pool stats on your own answer; only you see them. */
  pool?: { reads: number; eavesdrops: number; amount_cents: number };
};

export const MessageRow = memo(function MessageRow({
  message: m,
  mine,
  myId,
  highlighted,
  showReplies = true,
  onLongPress,
  onPress,
  onPressAuthor,
  onPressReplies,
  onPressQuote,
  onPressThread,
  onReact,
  pool,
}: MessageRowProps) {
  const { isDark } = useTheme();
  const band = useBandLabel(m.author?.band_id);
  const bookmarked = !!useMyBookmarks().data?.has(m.id);
  const removed = !!m.deleted_at;
  const reactions = Object.entries(m.reactions);

  if (m.kind === 'system') {
    return (
      <Txt size={12.5} color={tc(MUTED, 'fg')} center style={{ paddingVertical: 6 }}>
        {m.body}
      </Txt>
    );
  }

  const openAuthor = () => m.author_id && onPressAuthor?.(m.author_id);

  return (
    <View
      style={{
        paddingHorizontal: 14,
        paddingVertical: 6,
        flexDirection: 'row',
        gap: 8,
        justifyContent: mine ? 'flex-end' : 'flex-start',
      }}
    >
      {!mine ? (
        <Pressable
          disabled={!m.author_id || !onPressAuthor}
          onPress={openAuthor}
          accessibilityLabel={`${m.author?.name ?? 'Member'} profile`}
        >
          <Avatar
            name={m.author?.name}
            path={m.author?.avatar_path}
            seed={m.author?.id}
            size={28}
          />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, gap: 6, alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {!mine ? (
          <Pressable
            disabled={!m.author_id || !onPressAuthor}
            onPress={openAuthor}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 }}
            accessibilityRole="button"
            accessibilityLabel={`${m.author?.name ?? 'Member'} profile`}
          >
            <Txt
              size={13.5}
              weight={700}
              color={tc('#FFFFFF', 'fg')}
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {m.author?.name || 'Member'}
            </Txt>
            {m.author?.crowned ? <Crown size={14} /> : null}
            {m.author?.product_name ? (
              <Txt size={12.5} color={tc(MUTED, 'fg')} numberOfLines={1} style={{ flexShrink: 1 }}>
                building {m.author.product_name}
              </Txt>
            ) : null}
            <Txt font="mono" size={11.5} weight={600} color={tc(htg.verified, 'fg')}>
              {m.author?.exact_mrr_cents != null
                ? formatMrr(m.author.exact_mrr_cents)
                : (band ?? '')}
            </Txt>
          </Pressable>
        ) : null}

        <View
          style={{
            alignSelf: 'stretch',
            flexDirection: mine ? 'row-reverse' : 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Pressable
            onLongPress={() => !removed && onLongPress?.(m)}
            onPress={onPress && !removed ? () => onPress(m) : undefined}
            delayLongPress={280}
            style={{
              maxWidth: mine ? '82%' : bookmarked ? '90%' : '100%',
              flexShrink: 1,
              backgroundColor: removed
                ? 'transparent'
                : mine
                  ? isDark
                    ? htg.mineBubble
                    : '#2E5CFF'
                  : highlighted
                    ? tc('#2E332F', 'bg')
                    : tc(htg.otherBubble, 'bg'),
              borderRadius: 18,
              borderTopLeftRadius: mine ? 18 : 6,
              borderBottomRightRadius: mine ? 6 : 18,
              paddingHorizontal: removed ? 0 : 14,
              paddingVertical: removed ? 0 : 10,
              gap: 8,
              borderWidth: highlighted ? 1.5 : 0,
              borderColor: tc(htg.yours, 'line'),
            }}
          >
            {removed ? (
              <Txt size={14} color={tc(MUTED, 'fg')} style={{ fontStyle: 'italic' }}>
                {m.kind === 'answer' ? 'Answer removed by author' : 'Message removed'}
              </Txt>
            ) : (
              <>
                {m.quoted ? (
                  <Pressable
                    disabled={!onPressQuote}
                    onPress={() => onPressQuote?.(m)}
                    accessibilityRole="button"
                    accessibilityHint="Shows the original message"
                    style={{
                      borderLeftWidth: 3,
                      borderLeftColor: tc(htg.verified, 'line'),
                      paddingLeft: 8,
                      gap: 2,
                    }}
                  >
                    <Txt
                      size={12}
                      weight={700}
                      color={
                        mine
                          ? isDark
                            ? '#555'
                            : '#FFFFFF'
                          : tc('#C9CEC8', 'fg')
                      }
                    >
                      {m.quoted.author_name ?? 'Member'}
                    </Txt>
                    <Txt
                      size={13}
                      color={
                        mine
                          ? isDark
                            ? '#555'
                            : 'rgba(255,255,255,0.85)'
                          : tc('#C9CEC8', 'fg')
                      }
                      numberOfLines={2}
                    >
                      {m.quoted.deleted_at ? 'Message removed' : m.quoted.body}
                    </Txt>
                  </Pressable>
                ) : null}
                {m.media.length ? (
                  <MediaGrid
                    media={m.media}
                    mine={mine}
                    sender={mine ? 'You' : m.author?.name || 'Member'}
                    sentAt={m.created_at}
                    onLongPress={onLongPress ? () => onLongPress(m) : undefined}
                  />
                ) : null}
                {m.poll ? (
                  <PollCard
                    poll={m.poll}
                    question={m.body}
                    mine={mine}
                    onLongPress={onLongPress ? () => onLongPress(m) : undefined}
                  />
                ) : m.body ? (
                  <Txt
                    size={15.5}
                    lh={1.4}
                    color={mine ? (isDark ? htg.mineInk : '#FFFFFF') : tc('#FFFFFF', 'fg')}
                    selectable
                  >
                    {m.body}
                  </Txt>
                ) : null}
              </>
            )}
          </Pressable>
          {bookmarked && !removed ? (
            <Glyph source={glyphs.save} size={14} color={tc(MUTED, 'fg')} />
          ) : null}
        </View>

        {m.answered_late || m.edited_at || (m.kind === 'thread_reply' && m.also_in_group) ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {m.kind === 'thread_reply' && m.also_in_group ? (
              <Txt
                font="mono"
                size={10.5}
                weight={onPressThread ? 700 : 400}
                color={onPressThread ? tc(htg.yours, 'fg') : tc(MUTED, 'fg')}
                onPress={onPressThread ? () => onPressThread(m) : undefined}
                suppressHighlighting
                accessibilityRole={onPressThread ? 'link' : undefined}
              >
                {onPressThread ? 'replied in thread \u203a' : 'replied in thread'}
              </Txt>
            ) : null}
            {m.answered_late || (m.edited_at && !removed) ? (
              <Txt font="mono" size={10.5} color={tc(MUTED, 'fg')}>
                {[
                  m.answered_late ? 'answered late' : null,
                  m.edited_at && !removed ? 'edited' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
            ) : null}
          </View>
        ) : null}

        {mine && pool && pool.reads > 0 && !removed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Glyph source={glyphs.eye} size={13} color={tc('#C9CEC8', 'fg')} />
              <Txt size={12} weight={600} color={tc('#C9CEC8', 'fg')}>
                {pool.reads - pool.eavesdrops}{' '}
                {pool.reads - pool.eavesdrops === 1 ? 'peek' : 'peeks'}
              </Txt>
            </View>
            {pool.eavesdrops ? (
              <Txt size={12} weight={600} color={tc(htg.eavesdrop, 'fg')}>
                {pool.eavesdrops} {pool.eavesdrops === 1 ? 'eavesdrop' : 'eavesdrops'}
              </Txt>
            ) : null}
            {pool.amount_cents > 0 ? (
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 9,
                  backgroundColor: tc(htg.pool, 'bg'),
                }}
              >
                <Txt size={12} weight={600} color="#FFFFFF">
                  +${(pool.amount_cents / 100).toFixed(2)}
                </Txt>
              </View>
            ) : null}
          </View>
        ) : null}

        {reactions.length || (showReplies && m.reply_count > 0) ? (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 6,
              alignItems: 'center',
              justifyContent: mine ? 'flex-end' : 'flex-start',
            }}
          >
            {reactions.map(([emoji, users]) => {
              const on = !!myId && users.includes(myId);
              return (
                <Pressable
                  key={emoji}
                  onPress={() => onReact?.(m, emoji)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 8,
                    height: 26,
                    borderRadius: 13,
                    backgroundColor: on ? tc('rgba(255,255,0,0.16)', 'bg') : tc('#171A18', 'bg'),
                    borderWidth: 1,
                    borderColor: on ? tc(htg.yours, 'line') : tc('rgba(232,236,231,0.11)', 'line'),
                  }}
                  accessibilityLabel={`${emoji} ${users.length}`}
                >
                  <Txt size={13}>{emoji}</Txt>
                  <Txt font="mono" size={11.5} weight={600} color={tc('#FFFFFF', 'fg')}>
                    {users.length}
                  </Txt>
                </Pressable>
              );
            })}
            {showReplies && m.reply_count > 0 ? (
              <Pressable
                onPress={() => onPressReplies?.(m)}
                hitSlop={6}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
              >
                <Txt size={13} weight={700} color={tc(htg.yours, 'fg')}>
                  {m.reply_count} {m.reply_count === 1 ? 'reply' : 'replies'}
                </Txt>
                <Ionicons name="chevron-forward" size={13} color={tc(htg.yours, 'fg')} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
});
