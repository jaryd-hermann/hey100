import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';

import type { ChatMessage } from './api';
import { MessageRow } from './MessageRow';
import { ReactionBar } from './ReactionBar';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const EDIT_MINUTES = 15;
const DANGER = '#FF6B61';
/** Avatar (28) + gap (8) + row padding (14): where a bubble starts. */
const BUBBLE_INSET = 50;

export type MenuAction =
  | 'thread'
  | 'quote'
  | 'bookmark'
  | 'copy'
  | 'share'
  | 'edit'
  | 'delete'
  | 'report'
  | 'block'
  | 'dm';

/** [G5] Long-press: the message lifted over a dimmed room, reactions above it and actions below. */
export function MessageMenu({
  message: open,
  mine,
  bookmarked,
  canReact,
  inThread,
  readOnly,
  onClose,
  onDismissed,
  onReact,
  onAction,
}: {
  message: ChatMessage | null;
  mine: boolean;
  bookmarked: boolean;
  canReact: boolean;
  inThread?: boolean;
  /** [P2] Peeking: Copy, Bookmark, Report and Block only. */
  readOnly?: boolean;
  onClose: () => void;
  /** iOS: the menu has finished leaving the screen. */
  onDismissed?: () => void;
  onReact: (message: ChatMessage, emoji: string) => void;
  onAction: (message: ChatMessage, action: MenuAction) => void;
}) {
  useTheme();
  const insets = useSafeAreaInsets();
  // Keeps the Modal mounted while it fades out so iOS reports onDismiss.
  const [last, setLast] = useState(open);
  useEffect(() => {
    if (open) setLast(open);
  }, [open]);
  const message = open ?? last;
  if (!message) return null;

  const editable =
    mine &&
    !message.poll &&
    Date.now() - new Date(message.created_at).getTime() < EDIT_MINUTES * 60_000;
  const name = message.author?.name || 'them';
  const act = (action: MenuAction) => {
    onClose();
    if (action === 'copy') {
      void Clipboard.setStringAsync(message.body);
      return;
    }
    onAction(message, action);
  };

  const rows: {
    id: MenuAction;
    label: string;
    trailing?: React.ReactNode;
    danger?: boolean;
    show: boolean;
  }[] = [
    // Answers are discussed in threads, chat is answered with quotes (D35).
    {
      id: 'thread',
      label: 'Reply in thread',
      show: !inThread && (message.kind === 'answer' || message.kind === 'thread_reply'),
    },
    { id: 'quote', label: 'Quote in chat', show: !inThread && message.kind === 'chat' },
    {
      id: 'bookmark',
      label: bookmarked ? 'Remove bookmark' : 'Bookmark',
      trailing: <Glyph source={glyphs.save} size={17} color={tc('#FFFFFF', 'fg')} />,
      show: true,
    },
    // Only your own answers leave the app (spec rule 11).
    {
      id: 'share',
      label: 'Share as card',
      show: mine && message.kind === 'answer' && !!message.body,
    },
    { id: 'dm', label: `Message ${name} privately`, show: !mine && !!message.author_id },
    { id: 'copy', label: 'Copy', show: !!message.body },
    { id: 'edit', label: 'Edit', show: editable },
    { id: 'delete', label: 'Delete', danger: true, show: mine },
    { id: 'report', label: 'Report', danger: true, show: !mine },
    { id: 'block', label: `Block ${name}`, danger: true, show: !mine && !!message.author_id },
  ];
  const allowed = readOnly
    ? rows.filter((r) => ['bookmark', 'copy', 'report', 'block'].includes(r.id))
    : rows;
  const side = mine
    ? { alignSelf: 'flex-end' as const, marginRight: 14 }
    : { alignSelf: 'flex-start' as const, marginLeft: BUBBLE_INSET };

  return (
    <Modal
      visible={!!open}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      onDismiss={() => {
        setLast(null);
        onDismissed?.();
      }}
      statusBarTranslucent
    >
      <BlurView
        intensity={40}
        tint="dark"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <Pressable
        onPress={onClose}
        pointerEvents={open ? 'auto' : 'none'}
        accessibilityLabel="Close menu"
        style={{ flex: 1, backgroundColor: tc('rgba(0,0,0,0.72)', 'bg') }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingTop: insets.top + 12,
            paddingBottom: insets.bottom + 12,
            gap: 10,
          }}
          showsVerticalScrollIndicator={false}
        >
          {canReact ? (
            <View style={[side, { maxWidth: '86%' }]}>
              <ReactionBar
                active={(emoji) => (message.reactions[emoji] ?? []).length > 0}
                onPick={(emoji) => {
                  onClose();
                  onReact(message, emoji);
                }}
              />
            </View>
          ) : null}

          <View pointerEvents="none">
            <MessageRow
              message={{ ...message, reactions: {}, reply_count: 0 }}
              mine={mine}
              myId={null}
              highlighted
              showReplies={false}
            />
          </View>

          <View
            style={[
              side,
              {
                width: 240,
                borderRadius: 16,
                backgroundColor: tc('#232825', 'bg'),
                borderWidth: 1,
                borderColor: tc('rgba(255,255,255,0.12)', 'line'),
                overflow: 'hidden',
              },
            ]}
          >
            {allowed
              .filter((r) => r.show)
              .map((r, i) => (
                <Pressable
                  key={r.id}
                  onPress={() => act(r.id)}
                  accessibilityRole="button"
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 16,
                    paddingVertical: 12,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: tc('rgba(255,255,255,0.08)', 'line'),
                    backgroundColor: pressed ? tc('rgba(255,255,255,0.06)', 'bg') : 'transparent',
                  })}
                >
                  <Txt
                    size={15}
                    weight={500}
                    color={r.danger ? tc(DANGER, 'fg') : tc('#E8ECE7', 'fg')}
                  >
                    {r.label}
                  </Txt>
                  {r.trailing ?? null}
                </Pressable>
              ))}
          </View>
        </ScrollView>
      </Pressable>
    </Modal>
  );
}
