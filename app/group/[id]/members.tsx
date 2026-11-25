import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SearchField } from '@/components/ui/SearchField';
import { Txt } from '@/components/ui/Txt';
import { useGroupState } from '@/features/chat/api';
import { MemberRow, useMembers } from '@/features/chat/members';
import { BackHeader } from '@/features/profile/Rows';
import { useTheme } from '@/theme/ThemeProvider';

/** Every member of a group, from [G8] "All N members". */
export default function GroupMembers() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const state = useGroupState(groupId);
  const members = useMembers(groupId);
  const [query, setQuery] = useState('');

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = members.data ?? [];
    return q ? all.filter((m) => `${m.name} ${m.product_name ?? ''}`.toLowerCase().includes(q)) : all;
  }, [members.data, query]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader title={state.data ? `${state.data.member_count} members` : 'Members'} />
      {members.isLoading ? (
        <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(m) => m.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: insets.bottom + 30 }}
          ListHeaderComponent={
            <View style={{ marginBottom: 8 }}>
              <SearchField value={query} onChangeText={setQuery} placeholder="Search members" />
            </View>
          }
          ListEmptyComponent={
            <Txt muted center style={{ marginTop: 30 }}>
              {query ? 'No one matches that.' : 'No members to show.'}
            </Txt>
          }
          renderItem={({ item }) => <MemberRow member={item} onPress={() => router.push({ pathname: '/u/[id]', params: { id: item.id } })} />}
        />
      )}
    </View>
  );
}
