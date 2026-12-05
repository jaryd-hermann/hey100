import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

import {
  authorMrr,
  type Bookmark,
  type TldrAnswer,
  type TldrAuthor,
  type TldrInsight,
  type TldrQuestion,
  type TldrTheme,
} from './api';

const MUTED = '#8E968F';
const CARD = '#171A18';
const MONEY = '#00FF00';
const THEME_INK: Record<string, string> = {
  '#FFFF00': '#111',
  '#00FFFF': '#111',
  '#00FF00': '#111',
  '#E8ECE7': '#111',
};

function Kicker({ children, color = MUTED }: { children: string; color?: string }) {
  return (
    <Txt
      font="mono"
      size={10.5}
      weight={600}
      tracking={1}
      color={color}
      numberOfLines={1}
      style={{ flexShrink: 1 }}
    >
      {children.toUpperCase()}
    </Txt>
  );
}

function PeekPill({ open }: { open?: boolean }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 28,
        paddingHorizontal: 10,
        borderRadius: 14,
        backgroundColor: '#FFFFFF',
      }}
    >
      <Glyph source={open ? glyphs.unlock : glyphs.eye} size={14} color="#111" />
      <Txt size={11.5} weight={700} color="#111">
        {open ? 'Open' : 'Peek'}
      </Txt>
    </View>
  );
}

function TopPeekedTag() {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 8,
        backgroundColor: '#FFFFFF',
      }}
    >
      <Glyph source={glyphs.eye} size={10} color="#111" />
      <Txt font="mono" size={9} weight={700} color="#111">
        TOP PEEKED
      </Txt>
    </View>
  );
}

function AuthorLine({ author, size = 24 }: { author: TldrAuthor | null; size?: number }) {
  const router = useRouter();
  if (!author) return null;
  const mrr = authorMrr(author);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/u/[id]', params: { id: author.id } })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
    >
      <Avatar name={author.name} path={author.avatar_path} seed={author.id} size={size} />
      <Txt size={13} weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>
        {author.name?.split(' ')[0] ?? 'Member'}
      </Txt>
      {author.product_name ? (
        <Txt size={12} color={MUTED} numberOfLines={1} style={{ flexShrink: 1 }}>
          building {author.product_name}
        </Txt>
      ) : null}
      {mrr ? (
        <Txt font="mono" size={11} weight={600} color="#C6F24E" style={{ marginLeft: 'auto' }}>
          {mrr}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** Where a card goes: the day itself when you can read it, otherwise the group, which explains the peek. */
function useOpen() {
  const router = useRouter();
  return (groupId: string, messageId?: string | null, readable?: boolean) => {
    if (messageId && readable)
      router.push({
        pathname: '/group/[id]/thread/[messageId]',
        params: { id: groupId, messageId },
      });
    else router.push({ pathname: '/group/[id]', params: { id: groupId } });
  };
}

export function QuestionCard({ q }: { q: TldrQuestion }) {
  const open = useOpen();
  const locked = q.above > 0 && !q.readable;
  return (
    <Pressable
      onPress={() => open(q.group_id)}
      style={{
        padding: 14,
        borderRadius: 18,
        backgroundColor: '#000',
        borderWidth: 1,
        borderColor: q.eavesdropped ? htg.eavesdrop : 'rgba(232,236,231,0.2)',
        gap: 8,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          <Kicker
            color={q.eavesdropped ? htg.eavesdrop : MUTED}
          >{`Top question · ${q.label}`}</Kicker>
          {q.top_peeked ? <TopPeekedTag /> : null}
        </View>
        <Txt font="mono" size={12} weight={700} color={MONEY}>
          {formatMrr(q.participant_mrr_cents)}
        </Txt>
      </View>
      <Txt font="mono" size={16} weight={500} lh={1.25} color="#FFFFFF">
        {q.question}
      </Txt>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <View style={{ flexDirection: 'row' }}>
            {q.avatars.map((a, i) => (
              <View
                key={a.id}
                style={{
                  marginLeft: i ? -7 : 0,
                  borderRadius: 13,
                  borderWidth: 2,
                  borderColor: '#000',
                }}
              >
                <Avatar name={a.name} path={a.avatar_path} seed={a.id} size={22} />
              </View>
            ))}
          </View>
          <Txt size={12} color={MUTED} numberOfLines={1}>
            {`${q.answers} ${q.answers === 1 ? 'answer' : 'answers'} · ${q.replies} ${q.replies === 1 ? 'reply' : 'replies'}`}
          </Txt>
        </View>
        {locked ? <PeekPill /> : q.mine && !q.readable ? <AnswerPill /> : <PeekPill open />}
      </View>
    </Pressable>
  );
}

function AnswerPill() {
  return (
    <View
      style={{
        height: 28,
        paddingHorizontal: 10,
        borderRadius: 14,
        backgroundColor: htg.yours,
        justifyContent: 'center',
      }}
    >
      <Txt size={11.5} weight={700} color="#111">
        Answer to read
      </Txt>
    </View>
  );
}

export function AnswerCard({ a }: { a: TldrAnswer }) {
  const open = useOpen();
  const pink = a.eavesdropped;
  return (
    <Pressable
      onPress={() => open(a.group_id, a.message_id, a.readable)}
      style={{
        padding: 14,
        borderRadius: 18,
        backgroundColor: CARD,
        borderWidth: 1,
        borderColor: pink ? htg.eavesdrop : 'rgba(232,236,231,0.12)',
        gap: 8,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          <Kicker color={pink ? htg.eavesdrop : MUTED}>{`Top answer · ${a.label}`}</Kicker>
          {a.top_peeked ? <TopPeekedTag /> : null}
        </View>
        {a.reply_mrr_cents ? (
          <Txt font="mono" size={12} weight={700} color={MONEY}>
            {`${formatMrr(a.reply_mrr_cents)} in replies`}
          </Txt>
        ) : null}
      </View>
      <Txt size={12.5} color={MUTED} numberOfLines={2}>
        {a.question}
      </Txt>
      <AuthorLine author={a.author} />
      <Txt size={14} lh={1.42}>
        {`\u201C${a.body}${a.truncated ? '\u2026' : ''}\u201D`}
      </Txt>
      {!a.readable ? (
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Txt size={12} color={MUTED}>
            Peek to read the rest and the replies
          </Txt>
          <PeekPill />
        </View>
      ) : null}
    </Pressable>
  );
}

export function InsightCard({ i }: { i: TldrInsight }) {
  const pink = i.eavesdropped && !i.yours;
  const group = i.kind === 'group_insight';
  const bg = pink ? htg.eavesdrop : group ? htg.yours : CARD;
  const ink = pink ? '#FFFFFF' : group ? '#111' : '#E8ECE7';
  const kicker = group
    ? `${i.yours ? 'Your group' : (i.label ?? 'Group')}${i.theme_label ? ` · ${i.theme_label}` : ''}`
    : `Across groups · ${i.theme_label ?? 'Theme'}`;
  return (
    <View
      style={{
        padding: 14,
        borderRadius: 18,
        backgroundColor: bg,
        borderWidth: group ? 2 : 1,
        borderColor: group ? '#111' : 'rgba(232,236,231,0.12)',
        gap: 6,
      }}
    >
      <Kicker color={group ? (pink ? '#FFFFFF' : '#3A3A14') : MUTED}>{kicker}</Kicker>
      <Txt font="mono" size={15} weight={500} lh={1.25} color={ink}>
        {i.text}
      </Txt>
      {i.detail ? (
        <Txt size={12.5} lh={1.4} color={ink} style={{ opacity: 0.8 }}>
          {i.detail}
        </Txt>
      ) : null}
    </View>
  );
}

export function SavedCard({ b, onUnsave }: { b: Bookmark; onUnsave?: () => void }) {
  const open = useOpen();
  const tag = b.mine
    ? { bg: htg.yours, fg: '#111' }
    : b.eavesdropped
      ? { bg: htg.eavesdrop, fg: '#FFF' }
      : { bg: '#000', fg: '#FFF' };
  return (
    <Pressable
      onPress={() => b.group_id && !b.removed && open(b.group_id, b.message_id, true)}
      style={{
        padding: 14,
        borderRadius: 18,
        backgroundColor: CARD,
        borderWidth: 1,
        borderColor: 'rgba(232,236,231,0.12)',
        gap: 9,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        {b.label ? (
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 8,
              backgroundColor: tag.bg,
              borderWidth: tag.bg === '#000' ? 1 : 0,
              borderColor: 'rgba(255,255,255,0.4)',
            }}
          >
            <Txt font="mono" size={10} weight={700} color={tag.fg}>
              {b.label.toUpperCase()}
            </Txt>
          </View>
        ) : (
          <View />
        )}
        <Pressable onPress={onUnsave} hitSlop={10} accessibilityLabel="Remove bookmark">
          <Glyph source={glyphs.save} size={16} color={htg.yours} />
        </Pressable>
      </View>
      {b.question ? (
        <Txt font="mono" size={15} weight={500} lh={1.25}>
          {b.question}
        </Txt>
      ) : null}
      <View style={{ padding: 12, borderRadius: 14, backgroundColor: '#232825', gap: 6 }}>
        <AuthorLine author={b.author} size={22} />
        <Txt size={13.5} lh={1.4} color={b.removed ? MUTED : '#E8ECE7'}>
          {b.body || (b.removed ? 'This message was removed.' : '')}
        </Txt>
      </View>
    </Pressable>
  );
}

export function ThemeCard({ t, onPress }: { t: TldrTheme; onPress: () => void }) {
  const ink = THEME_INK[t.color.toUpperCase()] ?? '#FFFFFF';
  return (
    <Pressable
      onPress={onPress}
      style={{
        width: 210,
        padding: 14,
        borderRadius: 18,
        backgroundColor: t.color,
        borderWidth: 2,
        borderColor: '#111',
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt font="mono" size={10} weight={700} tracking={1} color={ink}>
          {t.label.toUpperCase()}
        </Txt>
        {t.hot ? (
          <View
            style={{
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: 8,
              backgroundColor: '#111',
            }}
          >
            <Txt font="mono" size={9} weight={700} color="#FFF">
              🔥 HOT
            </Txt>
          </View>
        ) : null}
      </View>
      <Txt font="mono" size={14.5} weight={500} lh={1.25} color={ink} numberOfLines={4}>
        {t.insight ?? t.blurb}
      </Txt>
      <Txt size={11.5} color={ink} style={{ opacity: 0.75, marginTop: 'auto' }}>
        {`${t.answers} answers${t.groups ? ` · ${t.groups} ${t.groups === 1 ? 'group' : 'groups'}` : ''}`}
      </Txt>
    </Pressable>
  );
}

export function ThemeRow({ t, onPress }: { t: TldrTheme; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 16,
        backgroundColor: CARD,
      }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.color }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={14.5} weight={700}>
          {t.label}
        </Txt>
        <Txt size={12} color={MUTED} numberOfLines={1}>
          {t.blurb}
        </Txt>
      </View>
      <Txt font="mono" size={12} weight={600} color="#C6F24E">
        {String(t.answers)}
      </Txt>
      <Ionicons name="chevron-forward" size={15} color={MUTED} />
    </Pressable>
  );
}
