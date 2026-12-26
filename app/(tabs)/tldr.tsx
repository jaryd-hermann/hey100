import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { EmptyState } from '@/components/ui/EmptyState';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { toggleBookmark } from '@/features/chat/api';
import {
  TLDR_KEY,
  useBookmarks,
  useTldrFeed,
  useTldrSearch,
  useTldrThemes,
  useTldrUsage,
  type Bookmark,
} from '@/features/tldr/api';
import {
  AnswerCard,
  InsightCard,
  QuestionCard,
  SavedCard,
  ThemeCard,
  ThemeRow,
} from '@/features/tldr/cards';
import { getSupabase } from '@/lib/supabase';
import { htg, layout } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type Tab = 'all' | 'week' | 'theme' | 'top_q' | 'top_a' | 'saved';
const TABS: { id: Tab; label: string; icon?: (typeof glyphs)['save'] }[] = [
  { id: 'all', label: 'All time' },
  { id: 'week', label: 'Week' },
  { id: 'theme', label: 'Theme' },
  { id: 'top_q', label: 'Top Q' },
  { id: 'top_a', label: 'Top A' },
  { id: 'saved', label: 'Saved', icon: glyphs.save },
];
const EMPTY: Record<Tab, { title: string; body: string }> = {
  all: {
    title: 'Your TLDR',
    body: "The best questions, answers and AI summaries from your group and the groups above you, ranked by the XP of who's talking. It fills up as founders answer each day's question.",
  },
  week: {
    title: 'Quiet week so far',
    body: "This week's top questions, answers and summaries from your group land here. Answer today's question to unlock your group's answers; groups above show as teasers you can peek.",
  },
  theme: {
    title: 'Nothing on this theme yet',
    body: 'Answers tagged with this theme show up here as founders talk about it.',
  },
  top_q: {
    title: 'Top questions',
    body: 'The questions that got the most answers and XP this week, across your group and the groups above you.',
  },
  top_a: {
    title: 'Top answers',
    body: 'The answers with the most replies, reactions and XP this week. Answer the daily question to unlock them.',
  },
  saved: { title: '', body: '' },
};
const MUTED = '#8E968F';
const ASK_BOTTOM = layout.tabBarBottom + layout.tabBarHeight + 12;

/** [R9] TLDR · [R9c] themes · [R9b] saved. Everything is scoped in SQL to what you could read in the chat. */
export default function Tldr() {
  useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('week');
  const [theme, setTheme] = useState<{ slug: string; label: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');

  const period = tab === 'all' ? 'all' : 'week';
  const feed = useTldrFeed(period, tab === 'theme' ? (theme?.slug ?? null) : null);
  const themes = useTldrThemes('week');
  const saved = useBookmarks();
  const search = useTldrSearch(searching ? query : '');
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await queryClient.invalidateQueries({ queryKey: TLDR_KEY });
    setRefreshing(false);
  };

  const unsave = async (b: Bookmark) => {
    if (b.message_id) await toggleBookmark(b.message_id).catch(() => null);
    else await getSupabase()?.from('bookmarks').delete().eq('id', b.id);
    void queryClient.invalidateQueries({ queryKey: TLDR_KEY });
  };

  const mixed = useMemo(() => {
    const d = feed.data;
    if (!d) return [];
    const out: React.ReactNode[] = [];
    const n = Math.max(d.questions.length, d.answers.length, d.insights.length);
    for (let i = 0; i < n && out.length < 30; i++) {
      if (d.questions[i])
        out.push(<QuestionCard key={`q${d.questions[i].day_id}`} q={d.questions[i]} />);
      if (d.answers[i])
        out.push(<AnswerCard key={`a${d.answers[i].message_id}`} a={d.answers[i]} />);
      if (d.insights[i]) out.push(<InsightCard key={`i${d.insights[i].id}`} i={d.insights[i]} />);
    }
    return out;
  }, [feed.data]);

  const body = () => {
    if (searching) {
      if (query.trim().length < 2)
        return <Note>Search answers, questions and your saved posts you can read.</Note>;
      if (search.isLoading)
        return <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />;
      const r = search.data;
      if (!r || (!r.answers.length && !r.questions.length && !r.saved.length))
        return <Note>Nothing you can read matches that.</Note>;
      return (
        <>
          {r.questions.map((q) => (
            <QuestionCard
              key={`sq${q.day_id}`}
              q={{
                ...q,
                answers: q.answers ?? 0,
                replies: q.replies ?? 0,
                participant_mrr_cents: q.participant_mrr_cents ?? 0,
                avatars: q.avatars ?? [],
                eavesdropped: q.eavesdropped ?? false,
              }}
            />
          ))}
          {r.answers.map((a) => (
            <AnswerCard key={`sa${a.message_id}`} a={a} />
          ))}
        </>
      );
    }

    if (tab === 'saved') {
      const list = saved.data ?? [];
      if (saved.isLoading)
        return <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />;
      if (!list.length)
        return (
          <EmptyState
            icon={glyphs.save}
            title="Nothing saved yet"
            body="Long-press any answer in a chat and tap Bookmark. The question comes with it."
          />
        );
      return (
        <>
          <Note>{`${list.length} saved · question + answer together`}</Note>
          {list.map((b) => (
            <SavedCard key={b.id} b={b} onUnsave={() => void unsave(b)} />
          ))}
        </>
      );
    }

    if (tab === 'theme' && !theme) {
      const list = themes.data ?? [];
      if (themes.isLoading)
        return <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />;
      if (!list.length)
        return (
          <EmptyState
            icon={glyphs.flame}
            title="Themes"
            body="As founders answer, answers get grouped into themes like pricing, hiring and channels. Hot themes this week show up here with a summary."
          />
        );
      const hot = list.filter((t) => t.hot || t.insight).slice(0, 6);
      return (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -16 }}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
          >
            {(hot.length ? hot : list.slice(0, 4)).map((t) => (
              <ThemeCard
                key={t.slug}
                t={t}
                onPress={() => setTheme({ slug: t.slug, label: t.label })}
              />
            ))}
          </ScrollView>
          <Note>{`${list.length} themes this week · across groups`}</Note>
          {list.map((t) => (
            <ThemeRow
              key={t.slug}
              t={t}
              onPress={() => setTheme({ slug: t.slug, label: t.label })}
            />
          ))}
        </>
      );
    }

    if (feed.isLoading)
      return <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginTop: 30 }} />;
    const d = feed.data;
    const cards =
      tab === 'top_q'
        ? (d?.questions ?? []).map((q) => <QuestionCard key={q.day_id} q={q} />)
        : tab === 'top_a'
          ? (d?.answers ?? []).map((a) => <AnswerCard key={a.message_id} a={a} />)
          : mixed;
    return (
      <>
        {tab === 'theme' && theme ? (
          <Pressable
            onPress={() => setTheme(null)}
            style={{
              alignSelf: 'flex-start',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              height: 30,
              paddingHorizontal: 12,
              borderRadius: 15,
              backgroundColor: tc(htg.yours, 'bg'),
            }}
          >
            <Txt size={12} weight={700} color={onYours()}>
              {theme.label}
            </Txt>
            <Ionicons name="close" size={14} color={onYours()} />
          </Pressable>
        ) : null}
        {cards.length ? (
          <>
            <Note>Ranked by the combined XP of everyone who answered or replied.</Note>
            {cards}
          </>
        ) : (
          <EmptyState icon={glyphs.sparkles} title={EMPTY[tab].title} body={EMPTY[tab].body} />
        )}
      </>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg'), paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 6, gap: 11 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            minHeight: 36,
          }}
        >
          {searching ? (
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                height: 40,
                paddingHorizontal: 14,
                borderRadius: 20,
                backgroundColor: tc('#171A18', 'bg'),
                marginRight: 10,
              }}
            >
              <Glyph source={glyphs.search} size={16} color={tc(MUTED, 'fg')} />
              <TextInput
                autoFocus
                value={query}
                onChangeText={setQuery}
                placeholder="Search TLDR"
                placeholderTextColor={tc(MUTED, 'fg')}
                returnKeyType="search"
                style={{ flex: 1, color: tc('#E8ECE7', 'fg'), fontSize: 15 }}
              />
            </View>
          ) : (
            <Txt font="logo" size={22} style={{ lineHeight: 22 }} accessibilityRole="header">
              TLDR
            </Txt>
          )}
          <Pressable
            onPress={() => {
              setSearching((v) => !v);
              setQuery('');
            }}
            accessibilityLabel={searching ? 'Close search' : 'Search'}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: tc('#171A18', 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {searching ? (
              <Ionicons name="close" size={17} color={tc('#E8ECE7', 'fg')} />
            ) : (
              <Glyph source={glyphs.search} size={17} color={tc('#E8ECE7', 'fg')} />
            )}
          </Pressable>
        </View>
        {!searching ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -16, flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}
          >
            {TABS.map((t) => {
              const on = t.id === tab;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => {
                    setTab(t.id);
                    if (t.id !== 'theme') setTheme(null);
                  }}
                  style={{
                    height: 30,
                    paddingHorizontal: 11,
                    borderRadius: 15,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    backgroundColor: on ? tc('#E8ECE7', 'bg') : tc('#171A18', 'bg'),
                  }}
                >
                  {t.icon ? (
                    <Glyph
                      source={t.icon}
                      size={13}
                      color={on ? tc('#111', 'fg') : tc('#C9CEC8', 'fg')}
                    />
                  ) : null}
                  <Txt size={12} weight={600} color={on ? tc('#111', 'fg') : tc('#C9CEC8', 'fg')}>
                    {t.label}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={tc(MUTED, 'fg')}
          />
        }
        contentContainerStyle={{
          padding: 16,
          paddingTop: 12,
          gap: 11,
          paddingBottom: ASK_BOTTOM + 100,
        }}
      >
        {body()}
      </ScrollView>

      {!searching ? (
        <AskBar onSend={(q) => router.push({ pathname: '/tldr/ask', params: { q } })} />
      ) : null}
    </View>
  );
}

function Note({ children }: { children: string }) {
  useTheme();
  return (
    <Txt size={12} color={tc(MUTED, 'fg')}>
      {children}
    </Txt>
  );
}

/** Type here; sending opens the full Ask chat [R10] with the question already asked. */
function AskBar({ onSend }: { onSend: (question: string) => void }) {
  useTheme();
  const router = useRouter();
  const me = useMe();
  const usage = useTldrUsage();
  const limit = usage.data?.limit;
  const left = limit != null ? Math.max(0, limit - (usage.data?.used ?? 0)) : null;
  const plan = me.data?.plan;
  const [text, setText] = useState('');
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', (e) =>
      setKeyboard(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const ready = text.trim().length > 0;
  const send = () => {
    if (!ready) return;
    onSend(text.trim());
    setText('');
    Keyboard.dismiss();
  };
  const bottom = keyboard ? keyboard + 10 : ASK_BOTTOM;
  return (
    <>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: bottom + 84,
          backgroundColor: tc('rgba(14,16,15,0.97)', 'bg'),
        }}
      />
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', left: 14, right: 14, bottom, gap: 6 }}
      >
        {left != null ? (
          <View
            style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 }}
          >
            <Txt size={11.5} weight={600} color={tc('#A9B0A9', 'fg')}>
              {`Member · ${left} of ${limit} asks left`}
            </Txt>
            <Txt
              size={11.5}
              weight={600}
              color={tc(htg.verified, 'fg')}
              onPress={() =>
                router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'pro' } })
              }
              suppressHighlighting
            >
              Unlimited with Pro ›
            </Txt>
          </View>
        ) : plan ? (
          <Txt
            size={11.5}
            weight={600}
            color={tc('#A9B0A9', 'fg')}
            style={{ paddingHorizontal: 6 }}
          >
            {`${plan[0].toUpperCase()}${plan.slice(1)} · unlimited asks`}
          </Txt>
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            minHeight: 52,
            paddingLeft: 16,
            paddingRight: 6,
            borderRadius: 26,
            backgroundColor: tc('#171A18', 'bg'),
            borderWidth: 1.5,
            borderColor: ready ? tc('#FFFFFF', 'line') : tc('rgba(232,236,231,0.22)', 'line'),
          }}
        >
          <Glyph source={glyphs.sparkles} size={18} color={tc('#FFFFFF', 'fg')} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Ask anything…"
            placeholderTextColor={tc(MUTED, 'fg')}
            returnKeyType="send"
            onSubmitEditing={send}
            maxLength={1000}
            multiline
            submitBehavior="blurAndSubmit"
            style={{
              flex: 1,
              color: tc('#E8ECE7', 'fg'),
              fontSize: 15,
              lineHeight: 20,
              paddingTop: 14,
              paddingBottom: 14,
              maxHeight: 120,
            }}
          />
          <Pressable
            onPress={send}
            disabled={!ready}
            accessibilityRole="button"
            accessibilityLabel="Ask"
            hitSlop={4}
          >
            <Glyph
              source={ready ? glyphs.sendSolid : glyphs.send}
              size={38}
              color={ready ? tc('#FFFFFF', 'fg') : tc('#5E655F', 'fg')}
            />
          </Pressable>
        </View>
      </View>
    </>
  );
}
