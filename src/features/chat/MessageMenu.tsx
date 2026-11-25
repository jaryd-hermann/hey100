import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { useTheme } from '@/theme/ThemeProvider';

import type { ChatMessage } from './api';

export const QUICK_REACTIONS = ['🔥', '💯', '👀', '🙏', '😂'] as const;
const EDIT_MINUTES = 15;

export type MenuAction = 'thread' | 'quote' | 'bookmark' | 'copy' | 'edit' | 'delete' | 'report' | 'block' | 'profile' | 'dm';

/** [G5] Long-press: reaction bar plus actions. */
export function MessageMenu({
  message,
  mine,
  bookmarked,
  canReact,
  inThread,
  onClose,
  onReact,
  onAction,
}: {
  message: ChatMessage | null;
  mine: boolean;
  bookmarked: boolean;
  canReact: boolean;
  inThread?: boolean;
  onClose: () => void;
  onReact: (message: ChatMessage, emoji: string) => void;
  onAction: (message: ChatMessage, action: MenuAction) => void;
}) {
  const { c } = useTheme();
  if (!message) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;

  const editable = mine && Date.now() - new Date(message.created_at).getTime() < EDIT_MINUTES * 60_000;
  const name = message.author?.name || 'them';
  const act = (action: MenuAction) => {
    onClose();
    if (action === 'copy') {
      void Clipboard.setStringAsync(message.body);
      return;
    }
    onAction(message, action);
  };

  const rows: { id: MenuAction; label: string; icon: keyof typeof Ionicons.glyphMap; danger?: boolean; show: boolean }[] = [
    { id: 'thread', label: 'Reply in thread', icon: 'chatbubbles-outline', show: !inThread && message.kind !== 'thread_reply' },
    { id: 'quote', label: 'Quote in chat', icon: 'return-up-back-outline', show: !inThread },
    { id: 'bookmark', label: bookmarked ? 'Remove bookmark' : 'Bookmark', icon: bookmarked ? 'bookmark' : 'bookmark-outline', show: true },
    { id: 'dm', label: `Message ${name} privately`, icon: 'paper-plane-outline', show: !mine && !!message.author_id },
    { id: 'copy', label: 'Copy', icon: 'copy-outline', show: !!message.body },
    { id: 'profile', label: `View ${name}\u2019s profile`, icon: 'person-outline', show: !mine && !!message.author_id },
    { id: 'edit', label: 'Edit', icon: 'create-outline', show: editable },
    { id: 'delete', label: 'Delete', icon: 'trash-outline', danger: true, show: mine },
    { id: 'report', label: 'Report', icon: 'flag-outline', danger: true, show: !mine },
    { id: 'block', label: `Block ${name}`, icon: 'hand-left-outline', danger: true, show: !mine && !!message.author_id },
  ];

  return (
    <Sheet visible onClose={onClose}>
      <View style={{ gap: 14 }}>
        {canReact ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', backgroundColor: c.raised, borderRadius: 28, padding: 6 }}>
            {QUICK_REACTIONS.map((emoji) => {
              const on = (message.reactions[emoji] ?? []).length > 0;
              return (
                <Pressable
                  key={emoji}
                  onPress={() => {
                    onClose();
                    onReact(message, emoji);
                  }}
                  accessibilityLabel={`React ${emoji}`}
                  style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.surface : 'transparent' }}
                >
                  <Txt size={26}>{emoji}</Txt>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={{ borderRadius: 16, backgroundColor: c.raised, overflow: 'hidden' }}>
          {rows
            .filter((r) => r.show)
            .map((r, i) => (
              <Pressable
                key={r.id}
                onPress={() => act(r.id)}
                accessibilityRole="button"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 16,
                  height: 50,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: c.line,
                }}
              >
                <Ionicons name={r.icon} size={19} color={r.danger ? c.danger : c.ink} />
                <Txt size={15.5} color={r.danger ? c.danger : c.ink}>
                  {r.label}
                </Txt>
              </Pressable>
            ))}
        </View>
      </View>
    </Sheet>
  );
}
