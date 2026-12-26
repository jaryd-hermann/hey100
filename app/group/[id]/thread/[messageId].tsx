import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  chatError,
  groupKey,
  postMessage,
  useBlockedIds,
  useGroupRealtime,
  useGroupState,
  useThread,
  type UploadControl,
} from '@/features/chat/api';
import { Composer } from '@/features/chat/Composer';
import { MessageRow } from '@/features/chat/MessageRow';
import { useMessageActions } from '@/features/chat/useMessageActions';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** [G6] Thread: parent, "N REPLIES", replies, and "Also send to group". */
export default function ThreadScreen() {
  useTheme();
  const { id, messageId } = useLocalSearchParams<{ id: string; messageId: string }>();
  const groupId = String(id);
  const parentId = String(messageId);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const state = useGroupState(groupId);
  const thread = useThread(groupId, parentId);
  const blocked = useBlockedIds();
  useGroupRealtime(groupId, !!state.data?.is_member);

  const actions = useMessageActions({
    groupId,
    myId: userId,
    canReact: !!state.data?.can_post,
    inThread: true,
  });
  const parent = thread.data?.parent;
  const replies = (thread.data?.replies ?? []).filter(
    (m) => !m.author_id || m.author_id === userId || !blocked.has(m.author_id),
  );

  const send = async (
    body: string,
    files: Parameters<typeof postMessage>[3],
    opts: { alsoInGroup: boolean; upload: UploadControl },
  ) => {
    if (!userId) return;
    try {
      await postMessage(groupId, userId, body, files, {
        parentId,
        alsoInGroup: opts.alsoInGroup,
        upload: opts.upload,
      });
      await queryClient.invalidateQueries({ queryKey: groupKey(groupId) });
    } catch (e) {
      throw new Error(chatError(e instanceof Error ? e.message : null));
    }
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}
    >
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingBottom: 10,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          borderBottomWidth: 1,
          borderBottomColor: tc('rgba(232,236,231,0.11)', 'line'),
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={tc('#FFFFFF', 'fg')} />
        </Pressable>
        <Txt font="mono" size={16} weight={600} numberOfLines={1} style={{ flex: 1 }}>
          Thread · {state.data?.label ?? ''}
        </Txt>
      </View>

      {thread.isLoading ? (
        <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ marginTop: 40 }} />
      ) : !parent ? (
        <Txt muted center style={{ marginTop: 40 }}>
          This thread isn&rsquo;t available.
        </Txt>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingVertical: 10 }}
          keyboardDismissMode="interactive"
        >
          <MessageRow
            message={parent}
            mine={parent.author_id === userId}
            myId={userId}
            showReplies={false}
            onLongPress={actions.openMenu}
            onReact={actions.onReact}
            onPressAuthor={(uid) => router.push({ pathname: '/u/[id]', params: { id: uid } })}
          />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          >
            <Txt font="mono" size={10.5} weight={700} color={tc('#8E968F', 'fg')} tracking={1}>
              {replies.length} {replies.length === 1 ? 'REPLY' : 'REPLIES'}
            </Txt>
            <View
              style={{ flex: 1, height: 1, backgroundColor: tc('rgba(232,236,231,0.11)', 'bg') }}
            />
          </View>
          {replies.map((m) => (
            <MessageRow
              key={m.id}
              message={m}
              mine={m.author_id === userId}
              myId={userId}
              showReplies={false}
              onLongPress={actions.openMenu}
              onReact={actions.onReact}
              onPressAuthor={(uid) => router.push({ pathname: '/u/[id]', params: { id: uid } })}
            />
          ))}
        </ScrollView>
      )}

      {parent && state.data?.can_post && !parent.deleted_at ? (
        <Composer mode="thread" onSend={send} />
      ) : null}
      {actions.sheets}
    </KeyboardAvoidingView>
  );
}
