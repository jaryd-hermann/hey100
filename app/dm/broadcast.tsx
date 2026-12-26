import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { useAuth } from '@/features/auth/AuthProvider';
import type { Attachment, UploadControl } from '@/features/chat/attachments';
import { Composer } from '@/features/chat/Composer';
import { MediaGrid } from '@/features/chat/MediaView';
import {
  BROADCAST_KEY,
  dmError,
  sendBroadcastDm,
  THREADS_KEY,
  useBroadcastPreview,
  type BroadcastDmRow,
} from '@/features/dms/api';
import { useTheme } from '@/theme/ThemeProvider';
import { onYours, tc } from '@/theme/color';
import { htg } from '@/theme/tokens';

/** Admin-only Broadcast DM flow for hermannjaryd@gmail.com.
 *  Looks and behaves like a regular DM room, but each sent message delivers a
 *  regular 1-to-1 DM from Jaryd to every active, non-fixture founder. */
export default function BroadcastDmScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { userId, isAdmin } = useAuth();
  const me = useMe();
  const canBroadcast = isAdmin && !!me.data?.profile.is_admin;
  const preview = useBroadcastPreview(canBroadcast);
  const list = useRef<FlatList<BroadcastDmRow>>(null);

  useEffect(() => {
    if (!me.isLoading && !canBroadcast) {
      router.back();
    }
  }, [canBroadcast, me.isLoading, router]);

  const recipientCount = preview.data?.recipient_count ?? 0;
  const data = useMemo(
    () => [...(preview.data?.broadcasts ?? [])].reverse(),
    [preview.data?.broadcasts],
  );

  const confirmSend = (count: number) =>
    new Promise<boolean>((resolve) => {
      const label = count === 1 ? '1 founder' : `all ${count} founders`;
      Alert.alert(
        'Send Broadcast DM?',
        `This will send a regular DM from you to ${label} right now.`,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Send to all', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });

  const send = async (body: string, files: Attachment[], upload: UploadControl) => {
    if (!userId || !canBroadcast) return;
    const confirmed = await confirmSend(recipientCount);
    if (!confirmed) throw new Error('send_cancelled');
    try {
      const res = await sendBroadcastDm(userId, body, files, upload);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast(
        res.recipient_count === 1
          ? 'Sent DM to 1 founder'
          : `Sent DM to ${res.recipient_count} founders`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BROADCAST_KEY }),
        queryClient.invalidateQueries({ queryKey: THREADS_KEY }),
      ]);
    } catch (e) {
      throw new Error(dmError(e instanceof Error ? e.message : null));
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingBottom: 10,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderBottomWidth: 1,
          borderBottomColor: c.line,
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={c.ink} />
        </Pressable>

        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: tc(htg.yours, 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="megaphone" size={17} color={onYours()} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Txt size={16} weight={700} numberOfLines={1}>
                Broadcast DM
              </Txt>
              <View
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 1.5,
                  borderRadius: 6,
                  backgroundColor: tc(htg.yours, 'bg'),
                }}
              >
                <Txt font="mono" size={9.5} weight={700} color={onYours()}>
                  ADMIN
                </Txt>
              </View>
            </View>
            <Txt size={12.5} muted numberOfLines={1}>
              {preview.isLoading
                ? 'Counting founders\u2026'
                : `${recipientCount === 1 ? '1 founder' : `All ${recipientCount} founders`} \u00B7 delivers as 1-to-1 DM`}
            </Txt>
          </View>
        </View>
      </View>

      {preview.isLoading ? (
        <ActivityIndicator color={c.muted} style={{ marginTop: 40, flex: 1 }} />
      ) : data.length === 0 ? (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 32,
            gap: 10,
          }}
        >
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              backgroundColor: c.raised,
              borderWidth: 1,
              borderColor: c.line,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="megaphone-outline" size={24} color={tc(htg.yours, 'fg')} />
          </View>
          <Txt size={16} weight={700} center>
            Message every founder at once
          </Txt>
          <Txt size={14} muted center lh={1.45}>
            Anything you send here lands as a normal 1-to-1 DM from you to{' '}
            {recipientCount === 1 ? '1 founder' : `all ${recipientCount} founders`}. Replies come
            back to your Private tab as individual threads.
          </Txt>
        </View>
      ) : (
        <FlatList
          ref={list}
          inverted
          data={data}
          keyExtractor={(m) => m.id}
          keyboardDismissMode="interactive"
          contentContainerStyle={{ padding: 12, gap: 10 }}
          renderItem={({ item }) => (
            <BroadcastBubble
              item={item}
              onCopy={() => {
                if (!item.body) return;
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                void Clipboard.setStringAsync(item.body);
                toast('Copied');
              }}
            />
          )}
        />
      )}

      <Composer
        mode="dm"
        placeholder={
          recipientCount > 0
            ? `Broadcast DM to ${recipientCount} ${recipientCount === 1 ? 'founder' : 'founders'}\u2026`
            : 'Broadcast DM\u2026'
        }
        onSend={(body, files, opts) => send(body, files, opts.upload)}
        videoNotes
      />
    </KeyboardAvoidingView>
  );
}

function BroadcastBubble({
  item,
  onCopy,
}: {
  item: BroadcastDmRow;
  onCopy: () => void;
}) {
  const { name } = useTheme();
  const isDark = name === 'dark';
  const bare = !item.body && item.media.length > 0 && item.media.every((x) => x.kind === 'video_note');

  const stamp = useMemo(() => {
    const d = new Date(item.created_at);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }, [item.created_at]);

  return (
    <View style={{ alignItems: 'flex-end', gap: 4 }}>
      <Pressable
        onLongPress={onCopy}
        delayLongPress={280}
        style={{
          maxWidth: '82%',
          backgroundColor: bare ? 'transparent' : isDark ? htg.mineBubble : '#2E5CFF',
          borderRadius: 18,
          paddingHorizontal: bare ? 0 : 14,
          paddingVertical: bare ? 0 : 10,
          gap: 8,
        }}
      >
        {item.media.length ? (
          <MediaGrid
            media={item.media}
            mine
            sender="You"
            sentAt={item.created_at}
            onLongPress={onCopy}
          />
        ) : null}
        {item.body ? (
          <Txt size={15.5} lh={1.4} color={isDark ? htg.mineInk : '#FFFFFF'} selectable>
            {item.body}
          </Txt>
        ) : null}
      </Pressable>
      <Txt font="mono" size={10.5} muted style={{ paddingHorizontal: 4 }}>
        Sent to {item.recipient_count} {item.recipient_count === 1 ? 'founder' : 'founders'} ·{' '}
        {stamp}
      </Txt>
    </View>
  );
}
