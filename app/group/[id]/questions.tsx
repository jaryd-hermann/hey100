import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '@/components/ui/Txt';
import { useAllQuestions, useGroupState } from '@/features/chat/api';
import { QuestionRow } from '@/features/chat/QuestionRow';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** Every question this group has had: a directory of the chat instead of scrolling back. */
export default function QuestionsScreen() {
  useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const state = useGroupState(groupId);
  const pages = useAllQuestions(groupId);
  const days = useMemo(() => (pages.data?.pages ?? []).flat(), [pages.data]);

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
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
        <View style={{ flex: 1 }}>
          <Txt font="mono" size={16} weight={600} numberOfLines={1}>
            All questions
          </Txt>
          <Txt size={12} color={tc('#8E968F', 'fg')} numberOfLines={1}>
            {state.data?.label ?? ''}
          </Txt>
        </View>
      </View>

      <FlatList
        data={days}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        onEndReached={() =>
          pages.hasNextPage && !pages.isFetchingNextPage && void pages.fetchNextPage()
        }
        onEndReachedThreshold={0.5}
        ItemSeparatorComponent={() => (
          <View
            style={{
              height: 1,
              backgroundColor: tc('rgba(232,236,231,0.12)', 'bg'),
              marginLeft: 16,
            }}
          />
        )}
        ListEmptyComponent={
          pages.isLoading ? (
            <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ marginTop: 40 }} />
          ) : null
        }
        ListFooterComponent={
          pages.isFetchingNextPage ? (
            <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ margin: 16 }} />
          ) : null
        }
        renderItem={({ item }) => (
          <QuestionRow
            day={item}
            today={state.data?.today?.date}
            onPress={() =>
              router.push({
                pathname: '/group/[id]/day/[date]',
                params: { id: groupId, date: item.date },
              })
            }
          />
        )}
      />
    </View>
  );
}
