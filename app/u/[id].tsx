import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useAuth } from '@/features/auth/AuthProvider';
import { BLOCKS_KEY, blockUser, unblockUser, useBlockedIds } from '@/features/chat/api';
import { dmError, openDm } from '@/features/dms/api';
import { useBandLabel } from '@/features/onboarding/useReference';
import { useActivity, useProfileAnswers } from '@/features/profile/api';
import { socialLabel, socialUrl } from '@/features/profile/socials';
import { formatMrr } from '@/features/revenue/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { getSupabase, publicUrl } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

/** [R8] Member profile (also your own Preview). Report and block are always reachable here (Guideline 1.2). */
export default function MemberProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const userIdParam = String(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const blocked = useBlockedIds();
  const [reporting, setReporting] = useState(false);
  const isBlocked = blocked.has(userIdParam);
  const mine = userIdParam === userId;

  const card = useQuery({
    queryKey: ['profile', userIdParam],
    queryFn: async () => {
      const { data, error } = await getSupabase()!.from('profile_cards').select('*').eq('id', userIdParam).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const p = card.data;
  const band = useBandLabel(p?.band_id);
  const activity = useActivity(userIdParam);
  const answers = useProfileAnswers(isBlocked ? null : userIdParam);
  const socials = Object.entries((p?.socials as Record<string, string> | null) ?? {}).filter(([, v]) => !!v);

  const toggleBlock = () => {
    const name = p?.name || 'this person';
    if (isBlocked) {
      unblockUser(userIdParam)
        .then(() => queryClient.invalidateQueries({ queryKey: BLOCKS_KEY }))
        .then(() => toast(`Unblocked ${name}`))
        .catch(() => toast('Could not unblock. Try again.'));
      return;
    }
    Alert.alert(`Block ${name}?`, 'You won\u2019t see their messages, and they can\u2019t DM you. They aren\u2019t told.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          blockUser(userIdParam)
            .then(() => queryClient.invalidateQueries({ queryKey: BLOCKS_KEY }))
            .then(() => toast('Blocked'))
            .catch(() => toast('Could not block. Try again.'));
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 4, paddingHorizontal: 12, paddingBottom: 6 }}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back" style={{ padding: 4, alignSelf: 'flex-start' }}>
          <Ionicons name="chevron-back" size={26} color={c.ink} />
        </Pressable>
      </View>

      {card.isLoading ? (
        <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
      ) : !p ? (
        <Txt muted center style={{ marginTop: 40 }}>
          This profile isn&rsquo;t available.
        </Txt>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 30, gap: 18 }}>
          <View style={{ alignItems: 'center', gap: 10 }}>
            <Avatar name={p.name} path={p.avatar_path} seed={p.id} size={92} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Txt font="mono" size={24} weight={700} tracking={-0.6}>
                {p.name || 'Member'}
              </Txt>
              {p.is_official ? <Ionicons name="checkmark-circle" size={18} color={htg.verified} /> : null}
            </View>
            {p.exact_mrr_cents != null || band ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: htg.verified, paddingHorizontal: 10, height: 26, borderRadius: 13 }}>
                <Ionicons name="checkmark-circle" size={13} color={htg.verifiedInk} />
                <Txt font="mono" size={12.5} weight={700} color={htg.verifiedInk}>
                  {p.exact_mrr_cents != null ? `${formatMrr(p.exact_mrr_cents)} MRR` : band}
                </Txt>
              </View>
            ) : null}
            {p.bio ? (
              <Txt size={15} lh={1.45} center muted>
                {p.bio}
              </Txt>
            ) : null}
          </View>

          {p.product_name ? (
            <Pressable
              disabled={!p.product_url}
              onPress={() => p.product_url && void Linking.openURL(p.product_url)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: c.surface }}
            >
              {p.product_icon_path ? (
                <Image source={{ uri: publicUrl('product-icons', p.product_icon_path) }} style={{ width: 48, height: 48, borderRadius: 12 }} />
              ) : (
                <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: c.raised }} />
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Txt size={16} weight={700}>
                  {p.product_name}
                </Txt>
                {p.product_one_liner ? (
                  <Txt size={13.5} muted numberOfLines={2}>
                    {p.product_one_liner}
                  </Txt>
                ) : null}
              </View>
              {p.product_url ? <Ionicons name="open-outline" size={18} color={c.muted} /> : null}
            </Pressable>
          ) : null}

          {socials.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {socials.map(([key, handle]) => (
                <Pressable
                  key={key}
                  onPress={() => void Linking.openURL(socialUrl(key, handle))}
                  style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: c.raised, justifyContent: 'center' }}
                >
                  <Txt size={13.5} weight={600}>
                    {`${socialLabel(key)} · ${handle.replace(/^https?:\/\//, '')}`}
                  </Txt>
                </Pressable>
              ))}
            </View>
          ) : null}

          {!mine && !isBlocked ? (
            <Pressable
              onPress={() =>
                void openDm(userIdParam)
                  .then((thread) => router.push({ pathname: '/dm/[id]', params: { id: thread } }))
                  .catch((e: Error) => toast(dmError(e.message)))
              }
              accessibilityRole="button"
              style={{ height: 50, borderRadius: 25, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}
            >
              <Ionicons name="paper-plane" size={17} color="#111" />
              <Txt size={16} weight={700} color="#111">
                Message
              </Txt>
            </Pressable>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Count label="ANSWERS" value={activity.data?.answers} />
            <Count label="QUESTIONS ASKED" value={activity.data?.questions_asked} />
            <Count label="PICKED" value={activity.data?.questions_picked} />
          </View>

          {answers.data?.length ? (
            <View style={{ gap: 10 }}>
              <Txt font="mono" size={11} weight={600} muted tracking={1}>
                ANSWERS YOU CAN READ
              </Txt>
              {answers.data.map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() => router.push({ pathname: '/group/[id]', params: { id: a.group_id } })}
                  style={{ padding: 14, borderRadius: 16, backgroundColor: c.surface, gap: 6 }}
                >
                  {a.question ? (
                    <Txt size={13} weight={600} color={htg.yours} numberOfLines={2}>
                      {a.question}
                    </Txt>
                  ) : null}
                  <Txt size={14.5} lh={1.4} numberOfLines={4}>
                    {a.body}
                  </Txt>
                </Pressable>
              ))}
            </View>
          ) : null}

          {!mine ? (
            <View style={{ borderRadius: 16, backgroundColor: c.surface, overflow: 'hidden', marginTop: 8 }}>
              <Row icon="flag-outline" label="Report" danger onPress={() => setReporting(true)} />
              <Row icon="hand-left-outline" label={isBlocked ? 'Unblock' : 'Block'} danger={!isBlocked} onPress={toggleBlock} top />
            </View>
          ) : null}
        </ScrollView>
      )}
      <ReportSheet target={reporting ? { type: 'user', id: userIdParam } : null} onClose={() => setReporting(false)} />
    </View>
  );
}

function Count({ label, value }: { label: string; value: number | undefined }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, padding: 12, borderRadius: 16, backgroundColor: c.surface, gap: 4 }}>
      <Txt font="mono" size={20} weight={700}>
        {value ?? '–'}
      </Txt>
      <Txt font="mono" size={9.5} weight={600} muted tracking={0.6}>
        {label}
      </Txt>
    </View>
  );
}

function Row({ icon, label, danger, top, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; danger?: boolean; top?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, height: 52, borderTopWidth: top ? 1 : 0, borderTopColor: c.line }}
    >
      <Ionicons name={icon} size={19} color={danger ? c.danger : c.ink} />
      <Txt size={15.5} color={danger ? c.danger : c.ink}>
        {label}
      </Txt>
    </Pressable>
  );
}
