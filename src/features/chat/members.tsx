import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { getSupabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

import { groupKey, type Author } from './api';

/** Current members of a group as profile cards (exact MRR only when they opted in). */
export function useMembers(groupId: string) {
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

export function MemberRow({ member, onPress }: { member: Author; onPress: () => void }) {
  const { c } = useTheme();
  const band = useBandLabel(member.band_id);
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
      <Avatar name={member.name} path={member.avatar_path} seed={member.id} size={36} />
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
