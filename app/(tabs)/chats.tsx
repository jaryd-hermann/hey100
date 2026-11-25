import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, View } from 'react-native';

import { Screen } from '@/components/layout/Screen';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { EmptyState } from '@/components/ui/EmptyState';
import { Txt } from '@/components/ui/Txt';
import { AccountMenuButton } from '@/features/account/AccountMenuButton';
import { useMyGroups, type GroupRow } from '@/features/chat/useMyGroups';
import { htg } from '@/theme/tokens';

/** [R3] Chats. Jaryd and DMs land with the DM task; the ladder in Phase 5. */
export default function Chats() {
  const groups = useMyGroups();
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      void groups.refetch();
    }, [groups.refetch]), // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (groups.isLoading) {
    return (
      <Screen headerRight={<AccountMenuButton />} tabBar={false}>
        <ActivityIndicator color={htg.yours} style={{ marginTop: 40 }} />
      </Screen>
    );
  }

  if (!groups.data?.length) {
    return (
      <Screen headerRight={<AccountMenuButton />} tabBar={false}>
        <EmptyState
          icon={require('../../assets/images/glyphs/message.png')}
          title="No chats yet"
          body="Your group and today's question show up here once you're placed."
        />
      </Screen>
    );
  }

  return (
    <Screen
      headerRight={<AccountMenuButton />}
      tabBar={false}
      contentStyle={{ gap: 10, paddingTop: 4 }}
      scrollProps={{
        refreshControl: <RefreshControl refreshing={groups.isRefetching} onRefresh={() => void groups.refetch()} tintColor="#8E968F" />,
      }}
    >
      {groups.data.map((g) => (
        <GroupItem key={g.group_id} group={g} onPress={() => router.push({ pathname: '/group/[id]', params: { id: g.group_id } })} />
      ))}
    </Screen>
  );
}

function GroupItem({ group: g, onPress }: { group: GroupRow; onPress: () => void }) {
  const preview = !g.answered_today
    ? g.today?.text ?? 'Today\u2019s question is on its way.'
    : g.last
      ? `${g.last.author_name ? `${g.last.author_name}: ` : ''}${g.last.body}`
      : 'No messages yet';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 20,
        backgroundColor: '#171A18',
        borderWidth: g.is_primary ? 1.5 : 1,
        borderColor: g.is_primary ? htg.yours : 'rgba(232,236,231,0.11)',
      }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: '#0E100F',
          borderWidth: 2,
          borderColor: htg.yours,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <AvatarStack people={g.members.slice(0, 3)} size={22} ring="#0E100F" />
        <View
          style={{
            position: 'absolute',
            right: -4,
            bottom: -2,
            minWidth: 20,
            height: 20,
            borderRadius: 10,
            paddingHorizontal: 4,
            backgroundColor: htg.yours,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt font="mono" size={10} weight={700} color={htg.yoursInk}>
            {g.member_count}
          </Txt>
        </View>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt font="mono" size={15.5} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
            {g.label}
          </Txt>
          {!g.answered_today && g.can_post ? (
            <View style={{ backgroundColor: htg.yours, paddingHorizontal: 6, height: 18, borderRadius: 9, justifyContent: 'center' }}>
              <Txt font="mono" size={9.5} weight={700} color={htg.yoursInk}>
                ANSWER
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt size={13.5} color="#8E968F" numberOfLines={2}>
          {preview}
        </Txt>
      </View>
      {g.answered_today && g.unread > 0 ? (
        <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: htg.yours, alignItems: 'center', justifyContent: 'center' }}>
          <Txt font="mono" size={11} weight={700} color={htg.yoursInk}>
            {g.unread > 99 ? '99+' : g.unread}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}
