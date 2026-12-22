import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Crown } from '@/components/brand/Crown';
import { Avatar } from '@/components/ui/Avatar';
import { Txt } from '@/components/ui/Txt';
import { useBandLabel } from '@/features/onboarding/useReference';
import { formatMrr } from '@/features/revenue/api';
import { getSupabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

import { groupKey, type Author } from './api';
import { tc } from '@/theme/color';

/** Current members of a group, highest real MRR first, as profile cards (exact MRR only when they opted in). */
export function useMembers(groupId: string) {
  return useQuery({
    queryKey: [...groupKey(groupId), 'members'],
    queryFn: async () => {
      const db = getSupabase()!;
      const { data: ids, error } = await db.rpc('group_member_order', { p_group: groupId });
      if (error) throw error;
      if (!ids?.length) return [];
      const [{ data }, { data: crowned }] = await Promise.all([
        db
          .from('profile_cards')
          .select('id, name, avatar_path, band_id, exact_mrr_cents, product_name, is_official')
          .in('id', ids),
        db.rpc('crowned_users', { p_ids: ids, p_group: groupId }),
      ]);
      const rank = new Map(ids.map((id, i) => [id, i]));
      const crowns = new Set(crowned ?? []);
      return ((data ?? []) as Author[])
        .map((a) => ({ ...a, crowned: crowns.has(a.id) }))
        .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    },
  });
}

export function MemberRow({ member, onPress }: { member: Author; onPress: () => void }) {
  const { c } = useTheme();
  const band = useBandLabel(member.band_id);
  return (
    <Pressable
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}
    >
      <Avatar name={member.name} path={member.avatar_path} seed={member.id} size={36} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt size={15} weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>
            {member.name || 'Member'}
          </Txt>
          {member.crowned ? <Crown size={15} /> : null}
        </View>
        {member.product_name ? (
          <Txt size={13} muted numberOfLines={1}>
            {member.product_name}
          </Txt>
        ) : null}
      </View>
      <Txt font="mono" size={12} weight={600} color={tc(htg.verified, 'fg')}>
        {member.exact_mrr_cents != null ? formatMrr(member.exact_mrr_cents) : (band ?? '')}
      </Txt>
      <Ionicons name="chevron-forward" size={16} color={c.muted} />
    </Pressable>
  );
}
