import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { dayLabel } from '@/features/chat/DayDivider';
import {
  usePastCategories,
  usePastQuestions,
  type PastQuestion,
  type PastSort,
} from '@/features/questions/past';
import { formatXp } from '@/features/revenue/api';
import { htg, layout } from '@/theme/tokens';

const MUTED = '#8E968F';
const SORTS: { id: PastSort; label: string }[] = [
  { id: 'recent', label: 'Most recent' },
  { id: 'answered', label: 'Most answered' },
  { id: 'power', label: 'Highest XP' },
  { id: 'peeks', label: 'Most peeks' },
];

/** [PQ] History (past questions): a feed of question threads across every group you can see, by category. */
export default function PastQuestionsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const categories = usePastCategories();
  const [category, setCategory] = useState<string | undefined>();
  const [sort, setSort] = useState<PastSort>('power');
  const [sorting, setSorting] = useState(false);

  useEffect(() => {
    if (!category && categories.data?.length) setCategory(categories.data[0].key);
  }, [categories.data, category]);

  const pages = usePastQuestions(category, sort);
  const rows = useMemo(() => (pages.data?.pages ?? []).flat(), [pages.data]);

  // Locked past days above open the question page, where Pro can spend a peek on that day.
  const open = (q: PastQuestion) =>
    q.readable || (q.above > 0 && q.date !== q.today)
      ? router.push({
          pathname: '/group/[id]/day/[date]',
          params: { id: q.group_id, date: q.date },
        })
      : router.push({ pathname: '/group/[id]', params: { id: q.group_id } });

  return (
    <View style={{ flex: 1, backgroundColor: '#0E100F', paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 6, gap: 11 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            minHeight: 36,
          }}
        >
          <Txt font="logo" size={22} style={{ lineHeight: 22 }} accessibilityRole="header">
            History
          </Txt>
          <Pressable
            onPress={() => setSorting(true)}
            accessibilityRole="button"
            accessibilityLabel={`Sort: ${SORTS.find((s) => s.id === sort)?.label}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              height: 36,
              paddingHorizontal: 12,
              borderRadius: 18,
              backgroundColor: '#171A18',
            }}
          >
            <Ionicons name="filter" size={15} color="#E8ECE7" />
            <Txt size={12.5} weight={600} color="#E8ECE7">
              {SORTS.find((s) => s.id === sort)?.label}
            </Txt>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingBottom: 4 }}
        >
          {(categories.data ?? []).map((c) => (
            <Pressable
              key={c.key}
              onPress={() => setCategory(c.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: c.key === category }}
              style={{
                paddingHorizontal: 12,
                height: 32,
                borderRadius: 16,
                justifyContent: 'center',
                backgroundColor: c.key === category ? '#E8ECE7' : '#171A18',
              }}
            >
              <Txt size={13} weight={600} color={c.key === category ? '#111111' : '#C9CEC8'}>
                {c.label} · {c.questions}
              </Txt>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(q) => q.id}
        contentContainerStyle={{
          paddingBottom: insets.bottom + layout.tabBarHeight + layout.tabBarBottom + 24,
        }}
        onEndReached={() =>
          pages.hasNextPage && !pages.isFetchingNextPage && void pages.fetchNextPage()
        }
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={pages.isRefetching}
            onRefresh={() => {
              void categories.refetch();
              void pages.refetch();
            }}
            tintColor={MUTED}
          />
        }
        ItemSeparatorComponent={() => (
          <View style={{ height: 1, backgroundColor: 'rgba(232,236,231,0.12)', marginLeft: 16 }} />
        )}
        ListEmptyComponent={
          pages.isLoading || categories.isLoading ? (
            <ActivityIndicator color={MUTED} style={{ marginTop: 40 }} />
          ) : (
            <Txt muted center style={{ marginTop: 40, paddingHorizontal: 32 }}>
              No answered questions here yet.
            </Txt>
          )
        }
        ListFooterComponent={
          pages.isFetchingNextPage ? (
            <ActivityIndicator color={MUTED} style={{ margin: 16 }} />
          ) : null
        }
        renderItem={({ item }) => <PastRow q={item} onPress={() => open(item)} />}
      />

      <SortMenu
        visible={sorting}
        top={insets.top + 48}
        value={sort}
        onPick={(s) => {
          setSort(s);
          setSorting(false);
        }}
        onClose={() => setSorting(false)}
      />
    </View>
  );
}

function PastRow({ q, onPress }: { q: PastQuestion; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={q.readable ? 'Opens every answer' : 'Opens the group to peek'}
      style={({ pressed }) => ({
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 8,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {q.readable ? (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(42,47,44,0)', '#2A2F2C']}
          start={{ x: 0.3, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Txt
          font="mono"
          size={10.5}
          weight={700}
          color={q.date === q.today ? htg.yours : MUTED}
          tracking={1}
        >
          {dayLabel(q.date, q.today)}
        </Txt>
        <Txt font="mono" size={10.5} color={MUTED}>
          ·
        </Txt>
        {q.readable ? null : <Glyph source={glyphs.lockSolid} size={10} color="#C9CEC8" />}
        <Txt
          font="mono"
          size={10.5}
          weight={700}
          color={q.readable ? '#C9CEC8' : '#FFFFFF'}
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {q.group_label}
        </Txt>
      </View>
      <Txt
        font="mono"
        size={15}
        weight={500}
        color="#FFFFFF"
        lh={1.3}
        tracking={-0.3}
        numberOfLines={3}
      >
        {q.text}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {q.faces.length ? (
          <AvatarStack people={q.faces} size={20} ring="#0E100F" ringWidth={1.5} />
        ) : null}
        <Txt size={12.5} color="#C9CEC8" style={{ flex: 1 }} numberOfLines={1}>
          {q.answers} {q.answers === 1 ? 'answer' : 'answers'}
          {q.replies ? ` · ${q.replies} ${q.replies === 1 ? 'reply' : 'replies'}` : ''}
        </Txt>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
          accessibilityLabel={`${q.peeks ?? 0} ${q.peeks === 1 ? 'peek' : 'peeks'}`}
        >
          <Glyph source={glyphs.eye} size={12} color="#C9CEC8" />
          <Txt font="mono" size={12} weight={700} color="#C9CEC8">
            {String(q.peeks ?? 0)}
          </Txt>
        </View>
        {q.power_cents > 0 ? (
          <Txt font="mono" size={12} weight={700} color={htg.verified}>
            {formatXp(q.power_cents)} XP
          </Txt>
        ) : null}
        {q.readable ? (
          <Ionicons name="chevron-forward" size={15} color="#5E655F" />
        ) : (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              height: 24,
              paddingHorizontal: 8,
              borderRadius: 12,
              backgroundColor: '#FFFFFF',
            }}
          >
            <Glyph source={glyphs.eye} size={12} color="#111111" />
            <Txt size={11} weight={700} color="#111111">
              Peek
            </Txt>
          </View>
        )}
      </View>
    </Pressable>
  );
}

function SortMenu({
  visible,
  top,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  top: number;
  value: PastSort;
  onPick: (sort: PastSort) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose}>
        <View
          style={{
            position: 'absolute',
            top,
            right: 16,
            width: 200,
            borderRadius: 16,
            backgroundColor: '#232825',
            overflow: 'hidden',
          }}
        >
          {SORTS.map((s, i) => (
            <Pressable
              key={s.id}
              onPress={() => onPick(s.id)}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: s.id === value }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 16,
                paddingVertical: 13,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: 'rgba(232,236,231,0.08)',
                backgroundColor: pressed ? '#2E332F' : 'transparent',
              })}
            >
              <Txt size={15} weight={500} color="#FFFFFF">
                {s.label}
              </Txt>
              {s.id === value ? <Ionicons name="checkmark" size={17} color={htg.yours} /> : null}
            </Pressable>
          ))}
        </View>
      </Pressable>
    </Modal>
  );
}
