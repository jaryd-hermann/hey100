import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import { getSupabase } from '@/lib/supabase';
import {
  groupKey,
  groupNotifyKey,
  setEavesdrop,
  setMuted,
  useGroupDays,
  useGroupState,
} from '@/features/chat/api';
import { NotifyModeCard } from '@/features/chat/NotifyModeCard';
import { EAVESDROPS_KEY } from '@/features/peek/useEavesdrops';
import { MemberRow, useMembers } from '@/features/chat/members';
import { QuestionRow } from '@/features/chat/QuestionRow';
import {
  leaveGroup,
  MY_GROUPS_KEY,
  profileError,
  rejoinGroup,
  useMyGroupList,
} from '@/features/profile/api';
import { confirmLeave } from '@/features/profile/confirmLeave';
import { formatXp } from '@/features/revenue/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const PREVIEW = 6;

/** [G8] Group info. */
export default function GroupInfo() {
  useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const state = useGroupState(groupId);
  const members = useMembers(groupId);
  const days = useGroupDays(groupId);
  const latest = (days.data?.pages[0] ?? []).slice(0, 5);
  // Group pages open full-screen behind the sheet, not inside it.
  const leaveTo = (href: Parameters<typeof router.push>[0]) => {
    router.back();
    router.push(href);
  };
  const mine = useMyGroupList();
  const [reporting, setReporting] = useState(false);
  const s = state.data;
  const list = members.data ?? [];
  const left = mine.data?.find((g) => g.group_id === groupId && !g.active);

  const refreshMembership = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
      queryClient.invalidateQueries({ queryKey: MY_GROUPS_KEY }),
      queryClient.invalidateQueries({ queryKey: ['group', 'mine'] }),
    ]);

  const parent = useQuery({
    queryKey: ['group-parent', groupId],
    queryFn: async () => {
      const { data } = await getSupabase()!
        .from('groups')
        .select('parent_group_id')
        .eq('id', groupId)
        .maybeSingle();
      return data?.parent_group_id ?? null;
    },
  });

  const stopEavesdrop = () =>
    void setEavesdrop(groupId, false)
      .then(() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
          queryClient.invalidateQueries({ queryKey: EAVESDROPS_KEY }),
        ]),
      )
      .then(() => toast('Stopped eavesdropping'))
      .catch(() => toast('Couldn\u2019t stop eavesdropping. Try again.'));

  const leave = () =>
    confirmLeave(
      s?.label ?? 'this group',
      () =>
        void leaveGroup(groupId)
          .then(refreshMembership)
          .then(() => {
            toast(`Left ${s?.label ?? 'the group'}`);
            router.dismissTo('/(tabs)/chats');
          })
          .catch((e: Error) => toast(profileError(e.message))),
    );

  const rejoin = () =>
    void rejoinGroup(groupId)
      .then(refreshMembership)
      .then(() => toast(`Back in ${s?.label ?? 'the group'}`))
      .catch((e: Error) => toast(profileError(e.message)));

  const toggleMute = async () => {
    if (!userId || !s) return;
    try {
      await setMuted(groupId, userId, !s.muted);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: groupKey(groupId) }),
        queryClient.invalidateQueries({ queryKey: groupNotifyKey(groupId) }),
      ]);
      toast(s.muted ? 'Notifications on' : 'Muted. No pushes from this group.');
    } catch {
      toast('Could not update. Try again.');
    }
  };

  const invite = () => router.push('/invite');

  return (
    <View style={{ flex: 1, backgroundColor: tc('#171A18', 'bg') }}>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 22,
          paddingBottom: insets.bottom + 24,
          gap: 12,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <Txt
            font="mono"
            size={22}
            weight={500}
            tracking={-0.9}
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {s?.label ?? ''}
          </Txt>
          <Pressable
            onPress={() => leaveTo({ pathname: '/group/[id]/search', params: { id: groupId } })}
            accessibilityLabel="Search this group"
            hitSlop={8}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: tc('#232825', 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Glyph source={glyphs.search} size={17} color={tc('#FFFFFF', 'fg')} />
          </Pressable>
        </View>

        <View
          style={{
            backgroundColor: tc('#0E100F', 'bg'),
            borderRadius: 20,
            borderWidth: 1,
            borderColor: tc('rgba(232,236,231,0.12)', 'line'),
            padding: 16,
            gap: 10,
          }}
        >
          <View
            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Txt font="mono" size={10.5} weight={600} color={tc('#8E968F', 'fg')} tracking={1}>
              COMBINED GROUP XP
            </Txt>
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
                backgroundColor: tc('#00FF00', 'bg'),
              }}
            >
              <Txt font="mono" size={9.5} weight={700} color={tc('#0020A1', 'fg')}>
                ✓ VERIFIED
              </Txt>
            </View>
          </View>
          <Txt font="mono" size={32} weight={600} color={tc(htg.yours, 'fg')} tracking={-1.6}>
            {formatXp(s?.combined_mrr_cents ?? 0)}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Stat label="founders" value={String(s?.member_count ?? 0)} />
            <Stat
              label="avg MRR"
              value={formatXp((s?.combined_mrr_cents ?? 0) / Math.max(s?.member_count ?? 1, 1))}
            />
            <Stat label="answered today" value={String(s?.answers_today ?? 0)} />
          </View>
        </View>

        {s?.is_member ? <NotifyModeCard groupId={groupId} /> : null}

        {list.length ? (
          <View
            style={{
              borderRadius: 16,
              backgroundColor: tc('#0E100F', 'bg'),
              paddingHorizontal: 12,
              paddingVertical: 2,
            }}
          >
            {list.slice(0, PREVIEW).map((m, i) => (
              <View
                key={m.id}
                style={{
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: tc('rgba(232,236,231,0.07)', 'line'),
                }}
              >
                <MemberRow
                  member={m}
                  onPress={() => router.push({ pathname: '/u/[id]', params: { id: m.id } })}
                />
              </View>
            ))}
          </View>
        ) : null}
        {list.length > PREVIEW ? (
          <Pressable
            onPress={() =>
              router.push({ pathname: '/group/[id]/members', params: { id: groupId } })
            }
            hitSlop={8}
            style={{ alignSelf: 'center' }}
          >
            <Txt size={13.5} weight={600} color={tc(htg.yours, 'fg')}>
              All {list.length} members ›
            </Txt>
          </Pressable>
        ) : null}

        {latest.length ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: 6,
              }}
            >
              <Txt font="mono" size={10.5} weight={600} color={tc('#8E968F', 'fg')} tracking={1}>
                LATEST QUESTIONS
              </Txt>
              <Txt
                size={13}
                weight={600}
                color={tc(htg.yours, 'fg')}
                onPress={() =>
                  leaveTo({ pathname: '/group/[id]/questions', params: { id: groupId } })
                }
                suppressHighlighting
              >
                All questions ›
              </Txt>
            </View>
            <View
              style={{ borderRadius: 16, backgroundColor: tc('#0E100F', 'bg'), overflow: 'hidden' }}
            >
              {latest.map((d, i) => (
                <View
                  key={d.id}
                  style={{
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: tc('rgba(232,236,231,0.07)', 'line'),
                  }}
                >
                  <QuestionRow
                    day={d}
                    today={s?.today?.date}
                    onPress={() =>
                      leaveTo({
                        pathname: '/group/[id]/day/[date]',
                        params: { id: groupId, date: d.date },
                      })
                    }
                  />
                </View>
              ))}
            </View>
            {parent.data && s?.is_member ? (
              <Txt
                size={13}
                weight={600}
                color={tc(htg.yours, 'fg')}
                onPress={() =>
                  leaveTo({ pathname: '/group/[id]/questions', params: { id: parent.data! } })
                }
                suppressHighlighting
              >
                Earlier, before the split ›
              </Txt>
            ) : null}
          </>
        ) : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {s?.is_member ? (
            <>
              <Action label="Invite" onPress={invite} />
              <Action label={s.muted ? 'Unmute' : 'Mute'} onPress={() => void toggleMute()} />
              <Action label="Leave group" danger onPress={leave} />
              <Action label="Report group" danger onPress={() => setReporting(true)} />
            </>
          ) : (
            <>
              {left?.can_rejoin ? <Action label="Rejoin group" onPress={rejoin} /> : null}
              {s?.peek?.state === 'eavesdropping' ? (
                <Action label="Stop eavesdropping" danger onPress={stopEavesdrop} />
              ) : null}
              <Action label="Report group" danger onPress={() => setReporting(true)} />
            </>
          )}
        </View>
      </ScrollView>
      <ReportSheet
        target={reporting ? { type: 'group', id: groupId } : null}
        onClose={() => setReporting(false)}
      />
    </View>
  );
}

function Action({
  label,
  danger,
  onPress,
}: {
  label: string;
  danger?: boolean;
  onPress: () => void;
}) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexBasis: '48%',
        flexGrow: 1,
        height: 46,
        borderRadius: 14,
        backgroundColor: tc('#232825', 'bg'),
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Txt size={14} weight={600} color={danger ? tc('#FF6B61', 'fg') : tc('#E8ECE7', 'fg')}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  useTheme();
  return (
    <View
      style={{
        flex: 1,
        padding: 9,
        borderRadius: 12,
        backgroundColor: tc('#171A18', 'bg'),
        gap: 2,
      }}
    >
      <Txt font="mono" size={15} weight={600} color={tc('#FFFFFF', 'fg')}>
        {value}
      </Txt>
      <Txt size={10.5} color={tc('#8E968F', 'fg')} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}
