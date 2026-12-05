import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { dmErrorToast, openDm } from '@/features/dms/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { ShareAnswerSheet } from '@/features/share/ShareAnswerSheet';
import { useAfterDismiss } from '@/lib/afterDismiss';

import {
  BLOCKS_KEY,
  blockUser,
  chatError,
  deleteMessage,
  editMessage,
  groupKey,
  react,
  toggleBookmark,
  useMyBookmarks,
  type ChatMessage,
  type ReportTarget,
} from './api';
import { MessageMenu, type MenuAction } from './MessageMenu';

/** Long-press menu, reactions, report and block for one group's messages. */
export function useMessageActions({
  groupId,
  myId,
  canReact,
  inThread,
  readOnly,
  onQuote,
}: {
  groupId: string;
  myId: string | null;
  canReact: boolean;
  inThread?: boolean;
  readOnly?: boolean;
  onQuote?: (message: ChatMessage) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const bookmarks = useMyBookmarks();
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: ReportTarget; id: string } | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const afterMenu = useAfterDismiss();

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
    [groupId, queryClient],
  );

  const onReact = useCallback(
    async (message: ChatMessage, emoji: string) => {
      if (!canReact) return;
      void Haptics.selectionAsync();
      try {
        await react(message.id, emoji);
        await refresh();
      } catch (e) {
        toast(chatError(e instanceof Error ? e.message : null));
      }
    },
    [canReact, refresh, toast],
  );

  const onAction = useCallback(
    async (message: ChatMessage, action: MenuAction) => {
      try {
        switch (action) {
          case 'share':
            setSharing(message.id);
            return;
          case 'thread':
            router.push({
              pathname: '/group/[id]/thread/[messageId]',
              params: { id: groupId, messageId: message.parent_id ?? message.id },
            });
            return;
          case 'quote':
            onQuote?.(message);
            return;
          case 'dm': {
            if (!message.author_id) return;
            const thread = await openDm(message.author_id).catch((e: Error) => {
              toast(
                dmErrorToast(e.message, () =>
                  router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'pro' } }),
                ),
              );
              return null;
            });
            if (thread) {
              router.push({
                pathname: '/dm/[id]',
                params: { id: thread, quote: message.id, quoteText: message.body.slice(0, 200) },
              });
            }
            return;
          }
          case 'bookmark': {
            const on = await toggleBookmark(message.id);
            await queryClient.invalidateQueries({ queryKey: ['bookmarks'] });
            toast(on ? 'Bookmarked' : 'Bookmark removed');
            return;
          }
          case 'edit':
            Alert.prompt(
              'Edit message',
              undefined,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Save',
                  onPress: (value?: string) => {
                    if (!value?.trim()) return;
                    editMessage(message.id, value.trim())
                      .then(refresh)
                      .catch((e: Error) => toast(chatError(e.message)));
                  },
                },
              ],
              'plain-text',
              message.body,
            );
            return;
          case 'delete':
            Alert.alert(
              message.kind === 'answer' ? 'Delete your answer?' : 'Delete message?',
              'Everyone will see it was removed. The day stays unlocked for you.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: () => {
                    deleteMessage(message.id)
                      .then(refresh)
                      .catch((e: Error) => toast(chatError(e.message)));
                  },
                },
              ],
            );
            return;
          case 'report':
            setReportTarget({ type: 'message', id: message.id });
            return;
          case 'block': {
            const id = message.author_id;
            if (!id) return;
            Alert.alert(
              `Block ${message.author?.name || 'this person'}?`,
              'You won\u2019t see their messages, and they can\u2019t DM you. They aren\u2019t told.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Block',
                  style: 'destructive',
                  onPress: () => {
                    blockUser(id)
                      .then(() => queryClient.invalidateQueries({ queryKey: BLOCKS_KEY }))
                      .then(() => toast('Blocked'))
                      .catch(() => toast('Could not block. Try again.'));
                  },
                },
              ],
            );
            return;
          }
          default:
            return;
        }
      } catch (e) {
        toast(chatError(e instanceof Error ? e.message : null));
      }
    },
    [groupId, onQuote, queryClient, refresh, router, toast],
  );

  const sheets = (
    <>
      <MessageMenu
        message={menuFor}
        mine={!!menuFor && menuFor.author_id === myId}
        bookmarked={!!menuFor && !!bookmarks.data?.has(menuFor.id)}
        canReact={canReact}
        inThread={inThread}
        readOnly={readOnly}
        onClose={() => setMenuFor(null)}
        onDismissed={afterMenu.flush}
        onReact={(m, e) => void onReact(m, e)}
        onAction={(m, a) => afterMenu.later(() => void onAction(m, a))}
      />
      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
      <ShareAnswerSheet messageId={sharing} onClose={() => setSharing(null)} />
    </>
  );

  return {
    openMenu: (message: ChatMessage) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setMenuFor(message);
    },
    onReact: (message: ChatMessage, emoji: string) => void onReact(message, emoji),
    reportGroup: () => setReportTarget({ type: 'group', id: groupId }),
    sheets,
  };
}
