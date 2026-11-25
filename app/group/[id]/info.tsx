import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { useAuth } from '@/features/auth/AuthProvider';
import { groupKey, setMuted, useGroupState, type Author } from '@/features/chat/api';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { getSupabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

const PREVIEW = 6;

function useMembers(groupId: string) {
  return useQuery({
    queryKey: [...groupKey(groupId), 'members'],
    queryFn: async () => {
      const db = getSupabase()!;
      const { data: rows, error } = await db.from('memberships').select('user_id').eq('group_id', groupId).is('left_at', null);
      if (error) throw error;
      const ids = (rows ?? []).map((r) => r.user_id);
      if (!ids.length) return [];
      const { data } = await db
        .from('profile_cards')
        .select('id, name, avatar_path, band_id, exact_mrr_cents, product_name, is_official')
        .in('id', ids)
        .order('name');
      return (data ?? []) as Author[];
    },
  });
}

/** [G8] Group info. */
export default function GroupInfo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const groupId = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const me = useMe();
  const state = useGroupState(groupId);
  const members = useMembers(groupId);
  const [all, setAll] = useState(false);
  const [reporting, setReporting] = useState(false);
  const s = state.data;
  const list = members.data ?? [];

  const toggleMute = async () => {
    if (!userId || !s) return;
    try {
      await setMuted(groupId, userId, !s.muted);
      await queryClient.invalidateQueries({ queryKey: groupKey(groupId) });
      toast(s.muted ? 'Notifications on' : 'Muted. You\u2019ll still get today\u2019s question.');
    } catch {
      toast('Could not update. Try again.');
    }
  };

  const invite = async () => {
    const code = me.data?.invite_code;
    await Share.share({
      message: code
        ? `Join me on htg.chat, where verified founders answer one question a day. My invite code: ${code} https://htg.chat/i/${code}`
        : 'Join me on htg.chat, where verified founders answer one question a day. https://htg.chat',
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 24, gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt font="mono" size={22} weight={700} tracking={-0.6}>
              {s?.label ?? ''}
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons name="eye" size={13} color={c.muted} />
              <Txt size={13} muted>
                {s?.peeks_today ?? 0} peeks today
              </Txt>
            </View>
          </View>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={24} color={c.ink} />
          </Pressable>
        </View>

        <View style={{ backgroundColor: '#000', borderRadius: 20, padding: 18, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt font="mono" size={11} weight={600} color="#8E968F" tracking={1}>
              COMBINED GROUP MRR
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="checkmark-circle" size={14} color={htg.verified} />
              <Txt font="mono" size={11} weight={700} color={htg.verified}>
                VERIFIED
              </Txt>
            </View>
          </View>
          <Txt font="mono" size={34} weight={700} color="#FFFFFF" tracking={-1.4}>
            {formatMrr(s?.combined_mrr_cents ?? 0)}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 24 }}>
            <Stat label="FOUNDERS" value={String(s?.member_count ?? 0)} />
            <Stat label="AVG MRR" value={formatMrr((s?.combined_mrr_cents ?? 0) / Math.max(s?.member_count ?? 1, 1))} />
            <Stat label="ANSWERS TODAY" value={String(s?.answers_today ?? 0)} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Action icon="person-add-outline" label="Invite" onPress={() => void invite()} />
          <Action icon={s?.muted ? 'notifications-outline' : 'notifications-off-outline'} label={s?.muted ? 'Unmute' : 'Mute'} onPress={() => void toggleMute()} />
          <Action icon="flag-outline" label="Report group" danger onPress={() => setReporting(true)} />
        </View>

        <View style={{ gap: 4 }}>
          <Txt font="mono" size={11} weight={600} muted tracking={1}>
            MEMBERS
          </Txt>
          {(all ? list : list.slice(0, PREVIEW)).map((m) => (
            <MemberRow key={m.id} member={m} onPress={() => router.push({ pathname: '/u/[id]', params: { id: m.id } })} />
          ))}
          {!all && list.length > PREVIEW ? (
            <Pressable onPress={() => setAll(true)} style={{ paddingVertical: 12 }}>
              <Txt size={14.5} weight={600} accent>
                All {list.length} members ›
              </Txt>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
      <ReportSheet target={reporting ? { type: 'group', id: groupId } : null} onClose={() => setReporting(false)} />
    </View>
  );
}

function MemberRow({ member, onPress }: { member: Author; onPress: () => void }) {
  const { c } = useTheme();
  const band = useBandLabel(member.band_id);
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
      <Avatar name={member.name} path={member.avatar_path} size={36} />
      <View style={{ flex: 1 }}>
        <Txt size={15} weight={600} numberOfLines={1}>
          {member.name || 'Member'}
        </Txt>
        {member.product_name ? (
          <Txt size={13} muted numberOfLines={1}>
            {member.product_name}
          </Txt>
        ) : null}
      </View>
      <Txt font="mono" size={12} weight={600} color={htg.verified}>
        {member.exact_mrr_cents != null ? formatMrr(member.exact_mrr_cents) : band ?? ''}
      </Txt>
      <Ionicons name="chevron-forward" size={16} color={c.muted} />
    </Pressable>
  );
}

function Action({ icon, label, danger, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; danger?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 14, borderRadius: 16, backgroundColor: c.raised }}
    >
      <Ionicons name={icon} size={20} color={danger ? c.danger : c.ink} />
      <Txt size={12.5} weight={600} color={danger ? c.danger : c.ink}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 3 }}>
      <Txt font="mono" size={10} weight={600} color="#8E968F" tracking={0.8}>
        {label}
      </Txt>
      <Txt font="mono" size={16} weight={700} color="#FFFFFF">
        {value}
      </Txt>
    </View>
  );
}
