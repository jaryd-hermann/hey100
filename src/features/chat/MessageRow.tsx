import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { memo } from 'react';
import { Pressable, View } from 'react-native';

import { Crown } from '@/components/brand/Crown';
import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

import { useMyBookmarks, type ChatMessage } from './api';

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
}: MessageRowProps) {
  const band = useBandLabel(m.author?.band_id);
  const bookmarked = !!useMyBookmarks().data?.has(m.id);
  const removed = !!m.deleted_at;
  const reactions = Object.entries(m.reactions);

  if (m.kind === 'system') {
    return (
      <Txt size={12.5} color={MUTED} center style={{ paddingVertical: 6 }}>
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
              color="#FFFFFF"
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {m.author?.name || 'Member'}
            </Txt>
            {m.author?.crowned ? <Crown size={14} /> : null}
            {m.author?.product_name ? (
              <Txt size={12.5} color={MUTED} numberOfLines={1} style={{ flexShrink: 1 }}>
                building {m.author.product_name}
              </Txt>
            ) : null}
            <Txt font="mono" size={11.5} weight={600} color={htg.verified}>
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
                  ? htg.mineBubble
                  : highlighted
                    ? '#2E332F'
                    : htg.otherBubble,
              borderRadius: 18,
              borderTopLeftRadius: mine ? 18 : 6,
              borderBottomRightRadius: mine ? 6 : 18,
              paddingHorizontal: removed ? 0 : 14,
              paddingVertical: removed ? 0 : 10,
              gap: 8,
              borderWidth: highlighted ? 1.5 : 0,
              borderColor: htg.yours,
            }}
          >
            {removed ? (
              <Txt size={14} color={MUTED} style={{ fontStyle: 'italic' }}>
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
                      borderLeftColor: htg.verified,
                      paddingLeft: 8,
                      gap: 2,
                    }}
                  >
                    <Txt size={12} weight={700} color={mine ? '#555' : '#C9CEC8'}>
                      {m.quoted.author_name ?? 'Member'}
                    </Txt>
                    <Txt size={13} color={mine ? '#555' : '#C9CEC8'} numberOfLines={2}>
                      {m.quoted.deleted_at ? 'Message removed' : m.quoted.body}
                    </Txt>
                  </Pressable>
                ) : null}
                {m.media.length ? <MediaGrid media={m.media} /> : null}
                {m.body ? (
                  <Txt size={15.5} lh={1.4} color={mine ? htg.mineInk : '#FFFFFF'} selectable>
                    {m.body}
                  </Txt>
                ) : null}
              </>
            )}
          </Pressable>
          {bookmarked && !removed ? <Glyph source={glyphs.save} size={14} color={MUTED} /> : null}
        </View>

        {m.answered_late || m.edited_at || (m.kind === 'thread_reply' && m.also_in_group) ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {m.kind === 'thread_reply' && m.also_in_group ? (
              <Txt
                font="mono"
                size={10.5}
                weight={onPressThread ? 700 : 400}
                color={onPressThread ? htg.yours : MUTED}
                onPress={onPressThread ? () => onPressThread(m) : undefined}
                suppressHighlighting
                accessibilityRole={onPressThread ? 'link' : undefined}
              >
                {onPressThread ? 'replied in thread \u203a' : 'replied in thread'}
              </Txt>
            ) : null}
            {m.answered_late || (m.edited_at && !removed) ? (
              <Txt font="mono" size={10.5} color={MUTED}>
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
                    backgroundColor: on ? 'rgba(255,255,0,0.16)' : '#171A18',
                    borderWidth: 1,
                    borderColor: on ? htg.yours : 'rgba(232,236,231,0.11)',
                  }}
                  accessibilityLabel={`${emoji} ${users.length}`}
                >
                  <Txt size={13}>{emoji}</Txt>
                  <Txt font="mono" size={11.5} weight={600} color="#FFFFFF">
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
                <Txt size={13} weight={700} color={htg.yours}>
                  {m.reply_count} {m.reply_count === 1 ? 'reply' : 'replies'}
                </Txt>
                <Ionicons name="chevron-forward" size={13} color={htg.yours} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
});

function MediaGrid({ media }: { media: ChatMessage['media'] }) {
  const single = media.length === 1;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      {media.map((item) => (
        <Image
          key={item.path}
          source={item.url ? { uri: item.url } : undefined}
          contentFit="cover"
          style={{
            width: single ? 220 : 108,
            height: single
              ? Math.round(220 * Math.min(1.4, (item.height ?? 1) / (item.width ?? 1)))
              : 108,
            borderRadius: 12,
            backgroundColor: '#3C3C3B',
          }}
        />
      ))}
    </View>
  );
}
