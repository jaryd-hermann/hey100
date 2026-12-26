import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Screen } from '@/components/layout/Screen';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMyGroups, type GroupRow } from '@/features/chat/useMyGroups';
import { PendingGroupSheet } from '@/features/chat/PendingGroupSheet';
import { usePendingGroup, type PendingGroup } from '@/features/chat/usePendingGroup';
import { useBroadcastPreview, useThreads, type ThreadRow } from '@/features/dms/api';
import { InviteSheet } from '@/features/invites/InviteSheet';
import { LadderSection } from '@/features/peek/LadderSection';
import { useEavesdrops, type EavesdropRow } from '@/features/peek/useEavesdrops';
import { useLadder } from '@/features/peek/useLadder';
import { useBandChange } from '@/features/revenue/bandChange';
import { listStamp } from '@/lib/time';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type Filter = 'all' | 'groups' | 'private' | 'requests';

/** [R3] Chats: Jaryd pinned, your groups, private DMs, requests and the HTG Ladder of groups above you. */
export default function Chats() {
  useTheme();
  const { isAdmin } = useAuth();
  const me = useMe();
  const canBroadcast = isAdmin && !!me.data?.profile.is_admin;
  const groups = useMyGroups();
  const threads = useThreads();
  const ladder = useLadder();
  const eavesdrops = useEavesdrops();
  const pending = usePendingGroup();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [pendingOpen, setPendingOpen] = useState(false);
  const bandChange = useBandChange();
  const broadcast = useBroadcastPreview(canBroadcast && filter === 'private');

  useFocusEffect(
    useCallback(() => {
      void groups.refetch();
      void threads.refetch();
      void ladder.refetch();
      void eavesdrops.refetch();
      void pending.refetch();
      void bandChange.refetch();
    }, [
      groups.refetch,
      threads.refetch,
      ladder.refetch,
      eavesdrops.refetch,
      pending.refetch,
      bandChange.refetch,
    ]), // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (bandChange.data) router.push('/band-change');
  }, [bandChange.data, router]);

  if (groups.isLoading || threads.isLoading) {
    return (
      <Screen headerRight={<MeButton />} tabBar>
        <ActivityIndicator color={tc(htg.yours, 'fg')} style={{ marginTop: 40 }} />
      </Screen>
    );
  }

  const all = threads.data ?? [];
  const official = all.filter((t) => t.other.is_official);
  const requests = all.filter((t) => t.is_request);
  const privates = all.filter((t) => !t.other.is_official && !t.is_request);
  const unreadPrivate = privates.reduce((n, t) => n + (t.unread > 0 ? 1 : 0), 0);

  if (!groups.data?.length && !all.length && !canBroadcast) {
    return (
      <Screen headerRight={<MeButton />} tabBar>
        <EmptyState
          icon={require('../../assets/images/glyphs/message.png')}
          title="No chats yet"
          body="Your group and today's question show up here once you're placed."
        />
      </Screen>
    );
  }

  const openThread = (t: ThreadRow) => router.push({ pathname: '/dm/[id]', params: { id: t.id } });
  const showGroups = filter === 'all' || filter === 'groups';
  const showPrivate = filter === 'all' || filter === 'private';

  return (
    <Screen
      headerRight={<MeButton />}
      tabBar
      contentStyle={{ gap: 0, paddingTop: 4 }}
      scrollProps={{
        refreshControl: (
          <RefreshControl
            refreshing={groups.isRefetching || threads.isRefetching}
            onRefresh={() => {
              void groups.refetch();
              void threads.refetch();
              void ladder.refetch();
              void pending.refetch();
            }}
            tintColor={tc('#8E968F', 'fg')}
          />
        ),
      }}
    >
      <PendingGroupSheet
        group={pending.data ?? null}
        visible={pendingOpen}
        onClose={() => setPendingOpen(false)}
      />
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
        <FilterChip label="All" on={filter === 'all'} onPress={() => setFilter('all')} />
        <FilterChip label="Groups" on={filter === 'groups'} onPress={() => setFilter('groups')} />
        <FilterChip
          label="Private"
          count={unreadPrivate || privates.length}
          on={filter === 'private'}
          onPress={() => setFilter('private')}
        />
        <FilterChip
          label="Requests"
          count={requests.length}
          on={filter === 'requests'}
          onPress={() => setFilter('requests')}
        />
      </View>

      <RevenueBanner />
      {filter === 'all'
        ? official.map((t) => <ThreadItem key={t.id} thread={t} onPress={() => openThread(t)} />)
        : null}
      {showGroups && !groups.data?.length ? (
        <Pressable
          onPress={() => router.push('/me')}
          style={{
            padding: 16,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: tc('rgba(232,236,231,0.11)', 'line'),
            gap: 4,
          }}
        >
          <Txt size={15} weight={700}>
            You&rsquo;re not in a group right now
          </Txt>
          <Txt size={13.5} color={tc('#8E968F', 'fg')}>
            Rejoin from your profile ›
          </Txt>
        </Pressable>
      ) : null}
      {showGroups
        ? (groups.data ?? []).map((g) => (
            <GroupItem
              key={g.group_id}
              group={g}
              onPress={() => router.push({ pathname: '/group/[id]', params: { id: g.group_id } })}
            />
          ))
        : null}
      {showGroups && pending.data ? (
        <PendingGroupItem row={pending.data} onPress={() => setPendingOpen(true)} />
      ) : null}
      {showGroups
        ? (eavesdrops.data ?? []).map((e) => (
            <EavesdropItem
              key={e.group_id}
              row={e}
              onPress={() => router.push({ pathname: '/group/[id]', params: { id: e.group_id } })}
            />
          ))
        : null}
      {filter === 'private' && canBroadcast ? (
        <BroadcastDmCard
          recipientCount={broadcast.data?.recipient_count}
          onPress={() => router.push('/dm/broadcast')}
        />
      ) : null}
      {showPrivate
        ? (filter === 'private' ? [...official, ...privates] : privates).map((t) => (
            <ThreadItem key={t.id} thread={t} onPress={() => openThread(t)} />
          ))
        : null}
      {filter === 'private' && !privates.length && !canBroadcast ? (
        <EmptyState
          icon={glyphs.messageSolid}
          title="Private chats"
          body="One-to-one DMs with founders in your groups. Open someone's profile from a group chat and tap Message to start one."
        />
      ) : null}
      {filter === 'requests' ? (
        requests.length ? (
          requests.map((t) => <ThreadItem key={t.id} thread={t} onPress={() => openThread(t)} />)
        ) : (
          <EmptyState
            icon={glyphs.questionSolid}
            title="Message requests"
            body="Only founders in your group, or in your revenue band and above, can message you. New messages wait here until you accept."
          />
        )
      ) : null}
      {showGroups && ladder.data ? (
        <View style={{ marginTop: 12 }}>
          <LadderSection ladder={ladder.data} />
        </View>
      ) : null}
      {filter === 'all' && requests.length ? (
        <Pressable onPress={() => setFilter('requests')} style={{ paddingVertical: 10 }}>
          <Txt size={14} weight={600} muted center>
            {requests.length} message {requests.length === 1 ? 'request' : 'requests'} ›
          </Txt>
        </Pressable>
      ) : null}
    </Screen>
  );
}

function FilterChip({
  label,
  count,
  on,
  onPress,
}: {
  label: string;
  count?: number;
  on: boolean;
  onPress: () => void;
}) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        height: 32,
        borderRadius: 16,
        backgroundColor: on ? tc('#E8ECE7', 'bg') : tc('#171A18', 'bg'),
      }}
    >
      <Txt size={13} weight={600} color={on ? tc('#111111', 'fg') : tc('#C9CEC8', 'fg')}>
        {count ? `${label} · ${count}` : label}
      </Txt>
    </Pressable>
  );
}

const MUTED = '#8E968F';
const DIVIDER = 'rgba(232,236,231,0.12)';

/** WhatsApp-style row: avatar, then name + stamp over preview + badge, with a hairline under the text. */
function ChatRow({
  avatar,
  title,
  stamp,
  stampColor,
  preview,
  trailing,
  card,
  onPress,
}: {
  avatar: React.ReactNode;
  title: React.ReactNode;
  stamp: string;
  stampColor: string;
  preview: string;
  trailing?: React.ReactNode;
  card?: boolean;
  onPress: () => void;
}) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingLeft: card ? 12 : 4,
        paddingRight: card ? 12 : 4,
        borderRadius: card ? 20 : 0,
        backgroundColor: card
          ? tc('#171A18', 'bg')
          : pressed
            ? tc('rgba(232,236,231,0.04)', 'bg')
            : 'transparent',
        borderWidth: card ? 1.5 : 0,
        borderColor: tc(htg.yours, 'line'),
        marginBottom: card ? 4 : 0,
      })}
    >
      {avatar}
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingVertical: 12,
          borderBottomWidth: card ? 0 : 1,
          borderBottomColor: tc(DIVIDER, 'line'),
        }}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {title}
            </View>
            {stamp ? (
              <Txt size={12} color={stampColor}>
                {stamp}
              </Txt>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt size={13.5} color={tc(MUTED, 'fg')} numberOfLines={2} style={{ flex: 1 }}>
              {preview}
            </Txt>
            {trailing}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function Badge({ count, color, ink }: { count: number; color: string; ink: string }) {
  return (
    <View
      style={{
        minWidth: 22,
        height: 22,
        borderRadius: 11,
        paddingHorizontal: 6,
        backgroundColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Txt font="mono" size={11} weight={700} color={ink}>
        {count > 99 ? '99+' : count}
      </Txt>
    </View>
  );
}

function ThreadItem({ thread: t, onPress }: { thread: ThreadRow; onPress: () => void }) {
  useTheme();
  const preview = t.last
    ? t.last.deleted
      ? 'Message removed'
      : t.last.body || (t.last.has_media ? 'Attachment' : '')
    : t.awaiting_reply
      ? 'Waiting for a reply'
      : '';
  const unread = t.unread > 0 && !t.muted;
  return (
    <ChatRow
      onPress={onPress}
      avatar={
        <View>
          <Avatar name={t.other.name} path={t.other.avatar_path} seed={t.other.id} size={52} />
          {t.other.is_official ? (
            <View
              style={{
                position: 'absolute',
                right: -2,
                bottom: -2,
                backgroundColor: tc('#0E100F', 'bg'),
                borderRadius: 10,
              }}
            >
              <Ionicons name="checkmark-circle" size={18} color={tc(htg.verified, 'fg')} />
            </View>
          ) : null}
        </View>
      }
      title={
        <Txt size={15.5} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
          {t.other.name || 'Member'}
          {t.other.is_official ? (
            <Txt size={13} color={tc(MUTED, 'fg')}>
              {'  '}founder, htg.chat
            </Txt>
          ) : t.other.product_name ? (
            <Txt size={13} color={tc(MUTED, 'fg')}>
              {'  '}
              {t.other.product_name}
            </Txt>
          ) : null}
        </Txt>
      }
      stamp={listStamp(t.last_message_at)}
      stampColor={unread ? tc('#FFFFFF', 'bg') : tc(MUTED, 'bg')}
      preview={preview}
      trailing={
        unread ? (
          <Badge count={t.unread} color={tc('#E8ECE7', 'fg')} ink={tc('#111111', 'fg')} />
        ) : t.muted ? (
          <Ionicons name="notifications-off" size={15} color={tc(MUTED, 'fg')} />
        ) : null
      }
    />
  );
}

function GroupItem({ group: g, onPress }: { group: GroupRow; onPress: () => void }) {
  useTheme();
  const preview = !g.answered_today
    ? (g.today?.text ?? 'Today\u2019s question is on its way.')
    : g.last
      ? `${g.last.author_name ? `${g.last.author_name}: ` : ''}${g.last.body}`
      : 'No messages yet';
  const unread = g.answered_today && g.unread > 0;

  return (
    <ChatRow
      card={g.is_primary}
      onPress={onPress}
      avatar={<GroupAvatar people={g.members} count={g.member_count} />}
      title={
        <>
          <Txt size={16} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
            {g.label}
          </Txt>
          {!g.answered_today && g.can_post ? (
            <View
              style={{
                backgroundColor: tc(htg.yours, 'bg'),
                paddingHorizontal: 6,
                height: 18,
                borderRadius: 9,
                justifyContent: 'center',
              }}
            >
              <Txt font="mono" size={9.5} weight={700} color={onYours(htg.yoursInk)}>
                ANSWER
              </Txt>
            </View>
          ) : null}
        </>
      }
      stamp={!g.answered_today && g.today ? 'Today' : listStamp(g.last?.created_at)}
      stampColor={unread || (!g.answered_today && g.today) ? tc(htg.yours, 'bg') : tc(MUTED, 'bg')}
      preview={preview}
      trailing={
        unread ? (
          <Badge count={g.unread} color={tc(htg.yours, 'fg')} ink={onYours(htg.yoursInk)} />
        ) : null
      }
    />
  );
}

/** [R3] An eavesdropped group above you: pink tag, today's question or the latest activity. */
function EavesdropItem({ row: e, onPress }: { row: EavesdropRow; onPress: () => void }) {
  useTheme();
  return (
    <ChatRow
      onPress={onPress}
      avatar={
        <GroupAvatar
          people={e.faces.map((f) => ({ ...f, name: f.name ?? '' }))}
          count={e.member_count}
        />
      }
      title={
        <>
          <Txt size={16} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
            {e.label}
          </Txt>
          <View
            style={{
              backgroundColor: tc(htg.eavesdrop, 'bg'),
              paddingHorizontal: 6,
              height: 18,
              borderRadius: 9,
              justifyContent: 'center',
            }}
          >
            <Txt font="mono" size={9.5} weight={700} color="#FFFFFF">
              EAVESDROPPING
            </Txt>
          </View>
        </>
      }
      stamp={listStamp(e.last_at ?? undefined)}
      stampColor={tc(htg.eavesdrop, 'bg')}
      preview={
        !e.active
          ? 'Ultimate ended · tap to stop or renew'
          : e.today
            ? `${e.today.answers} ${e.today.answers === 1 ? 'answer' : 'answers'} · ${e.today.text}`
            : 'No question yet today'
      }
    />
  );
}

/** A group you unlocked that opens at `min_members` founders: locked row, tapping only explains the wait. */
function PendingGroupItem({ row: p, onPress }: { row: PendingGroup; onPress: () => void }) {
  useTheme();
  return (
    <ChatRow
      onPress={onPress}
      avatar={
        <View
          style={{
            width: CLUSTER,
            height: CLUSTER,
            borderRadius: CLUSTER / 2,
            borderWidth: 2,
            borderColor: tc(htg.yours, 'line'),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Glyph source={glyphs.unlock} size={22} color={tc(htg.yours, 'fg')} />
        </View>
      }
      title={
        <Txt size={16} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
          {p.label}
          <Txt size={14} weight={600} color={tc(MUTED, 'fg')}>
            {'  '}(pending)
          </Txt>
        </Txt>
      }
      stamp=""
      stampColor={tc(MUTED, 'bg')}
      preview={`Unlocked · opens at ${p.min_members} founders`}
    />
  );
}

/** Disconnected revenue: a countdown through the grace window, then groups are paused (plan §6.5). */
function RevenueBanner() {
  useTheme();
  const router = useRouter();
  const revenue = useMe().data?.revenue;
  if (revenue?.status !== 'disconnected') return null;
  const days = revenue.grace_until
    ? Math.ceil((new Date(revenue.grace_until).getTime() - Date.now()) / 86_400_000)
    : 0;
  const paused = days <= 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/onboarding/revenue', params: { reconnect: '1' } })}
      style={{
        padding: 14,
        borderRadius: 18,
        marginBottom: 10,
        backgroundColor: paused ? tc('#FF3B30', 'bg') : tc('#FFD60A', 'bg'),
        gap: 3,
      }}
    >
      <Txt size={15} weight={700} color={tc('#111111', 'fg')}>
        {paused
          ? 'Your groups are paused'
          : `Reconnect your revenue within ${days} ${days === 1 ? 'day' : 'days'}`}
      </Txt>
      <Txt size={13.5} color={tc('rgba(17,17,17,0.75)', 'fg')}>
        {paused
          ? 'Reconnect to read and answer again. Reconnect ›'
          : "Your revenue isn't connected, so your groups pause after that. Reconnect ›"}
      </Txt>
    </Pressable>
  );
}

/**
 * Chats header: + opens your invite code ([C5]), and your avatar is the [ME] entry
 * (Settings, Log out and Delete account live behind it).
 */
function MeButton() {
  useTheme();
  const router = useRouter();
  const me = useMe();
  const p = me.data?.profile;
  const [inviting, setInviting] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Pressable
        onPress={() => setInviting(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Invite a founder"
        style={({ pressed }) => ({
          width: 36,
          height: 36,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Glyph source={glyphs.userPlusSolid} size={26} color={tc('#FFFFFF', 'fg')} />
      </Pressable>
      <Pressable
        onPress={() => router.push('/me')}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Your profile and settings"
      >
        <Avatar
          name={p?.name ?? ''}
          path={p?.avatar_path ?? null}
          seed={p?.id}
          size={36}
          ring={tc('rgba(255,255,255,0.85)', 'bg')}
          ringWidth={1.5}
        />
      </Pressable>
      <InviteSheet visible={inviting} onClose={() => setInviting(false)} />
    </View>
  );
}

const CLUSTER = 56;

/** Fractions of the circle (left, top, size) per bubble, as iMessage packs a group photo. */
const LAYOUTS: [number, number, number][][] = [
  [[0.11, 0.11, 0.78]],
  [
    [0.08, 0.1, 0.52],
    [0.44, 0.42, 0.46],
  ],
  [
    [0.08, 0.12, 0.5],
    [0.55, 0.22, 0.37],
    [0.28, 0.58, 0.33],
  ],
];

/** [R3] Group photo: other members (you only when alone) packed into a grey circle, with the member count. */
function GroupAvatar({ people, count }: { people: GroupRow['members']; count: number }) {
  useTheme();
  const shown = people.slice(0, 3);
  const layout = LAYOUTS[Math.max(0, shown.length - 1)];
  return (
    <View
      style={{
        width: CLUSTER,
        height: CLUSTER,
        borderRadius: CLUSTER / 2,
        backgroundColor: tc('#2A2E2B', 'bg'),
      }}
    >
      {shown.map((p, i) => {
        const [left, top, size] = layout[i];
        return (
          <View
            key={p.id}
            style={{ position: 'absolute', left: left * CLUSTER, top: top * CLUSTER }}
          >
            <Avatar
              name={p.name}
              path={p.avatar_path}
              seed={p.id}
              size={Math.round(size * CLUSTER)}
            />
          </View>
        );
      })}
      {count > 1 ? (
        <View
          style={{
            position: 'absolute',
            right: 3,
            bottom: 3,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 3,
            backgroundColor: tc('#000000', 'bg'),
            borderWidth: 1.5,
            borderColor: tc('#2A2E2B', 'line'),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt font="mono" size={9.5} weight={700} color={tc('#FFFFFF', 'fg')}>
            {count}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

function BroadcastDmCard({
  recipientCount,
  onPress,
}: {
  recipientCount?: number;
  onPress: () => void;
}) {
  const { c } = useTheme();
  const subtitle =
    typeof recipientCount === 'number'
      ? `Send a regular DM to ${recipientCount === 1 ? '1 founder' : `all ${recipientCount} founders`}`
      : 'Send a regular DM to all founders';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Broadcast DM"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 14,
        marginBottom: 10,
        borderRadius: 18,
        backgroundColor: c.raised,
        borderWidth: 1,
        borderColor: tc(htg.yours, 'line'),
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: tc(htg.yours, 'bg'),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="megaphone" size={20} color={onYours()} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt size={15.5} weight={700} numberOfLines={1}>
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
        <Txt size={13} muted numberOfLines={1}>
          {subtitle}
        </Txt>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.muted} />
    </Pressable>
  );
}
