import { useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { BLOCKS_KEY, unblockUser } from '@/features/chat/api';
import { THREADS_KEY } from '@/features/dms/api';
import { BackHeader } from '@/features/profile/Rows';
import { getSupabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';

type BlockedRow = { id: string; name: string; avatar_path: string | null; product_name: string | null; blocked_at: string };

/** Settings → Blocked users. Unblocking is always available here (Guideline 1.2). */
export default function BlockedUsers() {
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();

  const list = useQuery({
    queryKey: [...BLOCKS_KEY, 'list'],
    queryFn: async (): Promise<BlockedRow[]> => {
      const db = getSupabase()!;
      const { data: blocks, error } = await db.from('user_blocks').select('blocked_id, created_at').order('created_at', { ascending: false });
      if (error) throw error;
      if (!blocks?.length) return [];
      const { data: cards } = await db.from('profile_cards').select('id, name, avatar_path, product_name').in('id', blocks.map((b) => b.blocked_id));
      const byId = new Map((cards ?? []).map((p) => [p.id as string, p]));
      return blocks.map((b) => {
        const p = byId.get(b.blocked_id);
        return { id: b.blocked_id, name: p?.name ?? '', avatar_path: p?.avatar_path ?? null, product_name: p?.product_name ?? null, blocked_at: b.created_at };
      });
    },
  });

  const unblock = (row: BlockedRow) =>
    Alert.alert(`Unblock ${row.name || 'this person'}?`, 'They can see your messages again and message you if you share a group.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unblock',
        onPress: () =>
          void unblockUser(row.id)
            .then(() => Promise.all([queryClient.invalidateQueries({ queryKey: BLOCKS_KEY }), queryClient.invalidateQueries({ queryKey: THREADS_KEY })]))
            .then(() => toast(`Unblocked ${row.name || 'them'}`))
            .catch(() => toast('Could not unblock. Try again.')),
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader title="Blocked users" />
      {list.isLoading ? (
        <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
      ) : !list.data?.length ? (
        <Txt muted center style={{ marginTop: 40, paddingHorizontal: 30 }} lh={1.45}>
          You haven&rsquo;t blocked anyone. Block someone from their profile or any message, and they&rsquo;ll show up here.
        </Txt>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30, gap: 4 }}>
          {list.data.map((row) => (
            <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
              <Avatar name={row.name} path={row.avatar_path} seed={row.id} size={42} />
              <View style={{ flex: 1 }}>
                <Txt size={15.5} weight={600} numberOfLines={1}>
                  {row.name || 'Member'}
                </Txt>
                {row.product_name ? (
                  <Txt size={13} muted numberOfLines={1}>
                    {row.product_name}
                  </Txt>
                ) : null}
              </View>
              <Pressable
                onPress={() => unblock(row)}
                accessibilityRole="button"
                style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: c.raised, justifyContent: 'center' }}
              >
                <Txt size={13.5} weight={700}>
                  Unblock
                </Txt>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
