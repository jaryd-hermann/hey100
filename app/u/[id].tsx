import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Crown } from '@/components/brand/Crown';
import { Avatar } from '@/components/ui/Avatar';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { showActionSheet } from '@/lib/actionSheet';
import { useAfterDismiss } from '@/lib/afterDismiss';
import { listStamp } from '@/lib/time';
import { useAuth } from '@/features/auth/AuthProvider';
import { BLOCKS_KEY, blockUser, unblockUser, useBlockedIds } from '@/features/chat/api';
import { dmErrorToast, openDm } from '@/features/dms/api';
import { useBandLabel } from '@/features/onboarding/useReference';
import {
  useActivity,
  useProfileAnswers,
  useProfileInvites,
  useProfileQuestions,
  type InvitedBuilder,
} from '@/features/profile/api';
import { socialLabel, socialUrl } from '@/features/profile/socials';
import { formatMrr } from '@/features/revenue/api';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { openLink } from '@/lib/openLink';
import { getSupabase, publicUrl } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';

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
  const [buildersOpen, setBuildersOpen] = useState(false);
  const afterSheet = useAfterDismiss();
  const isBlocked = blocked.has(userIdParam);
  const mine = userIdParam === userId;

  const card = useQuery({
    queryKey: ['profile', userIdParam],
    queryFn: async () => {
      const { data, error } = await getSupabase()!
        .from('profile_cards')
        .select('*')
        .eq('id', userIdParam)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const p = card.data;
  const crowned = useQuery({
    queryKey: ['profile', userIdParam, 'crowned'],
    queryFn: async () => {
      const { data, error } = await getSupabase()!.rpc('crowned_users', { p_ids: [userIdParam] });
      if (error) throw error;
      return (data ?? []).includes(userIdParam);
    },
  });
  const band = useBandLabel(p?.band_id);
  const activity = useActivity(userIdParam);
  const invites = useProfileInvites(isBlocked ? null : userIdParam);
  const answers = useProfileAnswers(isBlocked ? null : userIdParam);
  const questions = useProfileQuestions(isBlocked ? null : userIdParam);
  const [tab, setTab] = useState<'answers' | 'questions'>('answers');
  const socials = Object.entries((p?.socials as Record<string, string> | null) ?? {}).filter(
    ([, v]) => !!v,
  );

  const toggleBlock = () => {
    const name = p?.name || 'this person';
    if (isBlocked) {
      unblockUser(userIdParam)
        .then(() => queryClient.invalidateQueries({ queryKey: BLOCKS_KEY }))
        .then(() => toast(`Unblocked ${name}`))
        .catch(() => toast('Could not unblock. Try again.'));
      return;
    }
    Alert.alert(
      `Block ${name}?`,
      'You won\u2019t see their messages, and they can\u2019t DM you. They aren\u2019t told.',
      [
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
      ],
    );
  };

  const verifiedLine = p
    ? p.exact_mrr_cents != null
      ? `${formatMrr(p.exact_mrr_cents)} MRR${p.revenue_provider ? ` · ${PROVIDER[p.revenue_provider as keyof typeof PROVIDER] ?? ''} \u2713` : ''}`
      : band
        ? `${band}${p.revenue_provider ? ` · ${PROVIDER[p.revenue_provider as keyof typeof PROVIDER] ?? ''} \u2713` : ''}`
        : null
    : null;

  const moreMenu = () =>
    showActionSheet(
      {
        options: ['Report', isBlocked ? 'Unblock' : 'Block', 'Cancel'],
        destructiveButtonIndex: isBlocked ? 0 : [0, 1],
        cancelButtonIndex: 2,
      },
      (index) => {
        if (index === 0) setReporting(true);
        if (index === 1) toggleBlock();
      },
    );

  const message = () => {
    if (mine) {
      toast('This is how founders see you. They tap here to DM you.');
      return;
    }
    void openDm(userIdParam)
      .then((thread) => router.push({ pathname: '/dm/[id]', params: { id: thread } }))
      .catch((e: Error) =>
        toast(
          dmErrorToast(e.message, () =>
            router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'pro' } }),
          ),
        ),
      );
  };

  const share = () =>
    void Share.share({
      message: [
        `${p?.name || 'A founder'} on htg.chat`,
        p?.product_name
          ? `${p.product_name}${p.product_one_liner ? ` · ${p.product_one_liner}` : ''}`
          : null,
        p?.product_url,
      ]
        .filter(Boolean)
        .join('\n'),
    });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View
        style={{
          paddingTop: insets.top + 4,
          paddingHorizontal: 12,
          paddingBottom: 6,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Back"
          style={{ padding: 4 }}
        >
          <Ionicons name="chevron-back" size={26} color={c.ink} />
        </Pressable>
        {!mine && p ? (
          <Pressable
            onPress={moreMenu}
            hitSlop={10}
            accessibilityLabel="Report or block"
            style={{ padding: 4 }}
          >
            <Ionicons name="ellipsis-horizontal" size={22} color={tc(MUTED, 'fg')} />
          </Pressable>
        ) : null}
      </View>

      {card.isLoading ? (
        <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
      ) : !p ? (
        <Txt muted center style={{ marginTop: 40 }}>
          This profile isn&rsquo;t available.
        </Txt>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 6,
            paddingBottom: insets.bottom + 30,
            gap: 14,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Avatar name={p.name} path={p.avatar_path} seed={p.id} size={76} />
            <View style={{ flex: 1, gap: 6, alignItems: 'flex-start' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Txt size={22} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
                  {p.name || 'Member'}
                </Txt>
                {crowned.data ? <Crown size={20} /> : null}
                {p.is_official ? (
                  <Ionicons name="checkmark-circle" size={18} color={tc(htg.verified, 'fg')} />
                ) : null}
              </View>
              {verifiedLine ? (
                <View
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    borderRadius: 9,
                    backgroundColor: tc(htg.yours, 'bg'),
                  }}
                >
                  <Txt font="mono" size={11} weight={700} color={onYours(htg.yoursInk)}>
                    {verifiedLine}
                  </Txt>
                </View>
              ) : null}
            </View>
          </View>

          {p.product_name ? (
            <Pressable
              disabled={!p.product_url}
              onPress={() => p.product_url && void openLink(p.product_url)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 12,
                borderRadius: 16,
                backgroundColor: tc('#171A18', 'bg'),
                borderWidth: 1,
                borderColor: tc('rgba(232,236,231,0.1)', 'line'),
              }}
            >
              {p.product_icon_path ? (
                <Image
                  source={{ uri: publicUrl('product-icons', p.product_icon_path) }}
                  style={{ width: 48, height: 48, borderRadius: 13 }}
                />
              ) : (
                <View
                  style={{ width: 48, height: 48, borderRadius: 13, backgroundColor: c.raised }}
                />
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Txt font="mono" size={16} weight={700} numberOfLines={1}>
                  {p.product_name}
                </Txt>
                {p.product_one_liner ? (
                  <Txt size={13} color={tc(MUTED, 'fg')} numberOfLines={2}>
                    {p.product_one_liner}
                  </Txt>
                ) : null}
              </View>
              {p.product_url ? (
                <Ionicons
                  name="arrow-up-outline"
                  size={18}
                  color={tc(MUTED, 'fg')}
                  style={{ transform: [{ rotate: '45deg' }] }}
                />
              ) : null}
            </Pressable>
          ) : null}

          {p.bio ? (
            <Txt size={15} lh={1.45}>
              {p.bio}
            </Txt>
          ) : null}

          {invites.data && (invites.data.invited_by || invites.data.invited_count > 0) ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingVertical: 11,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: tc('#171A18', 'bg'),
                borderWidth: 1,
                borderColor: tc('rgba(232,236,231,0.1)', 'line'),
              }}
            >
              {invites.data.invited_by ? (
                <Pressable
                  onPress={() => {
                    const inviterId = invites.data?.invited_by?.id;
                    if (inviterId && inviterId !== userIdParam) {
                      router.push({ pathname: '/u/[id]', params: { id: inviterId } });
                    }
                  }}
                  accessibilityRole="link"
                  accessibilityLabel={`Invited to the chat by ${invites.data.invited_by.name || 'Member'}`}
                  style={({ pressed }) => ({
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    opacity: pressed ? 0.72 : 1,
                  })}
                >
                  <Avatar
                    name={invites.data.invited_by.name}
                    path={invites.data.invited_by.avatar_path}
                    seed={invites.data.invited_by.id}
                    size={24}
                  />
                  <Txt size={13} lh={1.35} color={tc(MUTED, 'fg')} style={{ flex: 1 }}>
                    Invited to the chat by{' '}
                    <Txt size={13} weight={700} color="#FF00FF">
                      {invites.data.invited_by.name || 'Member'}
                    </Txt>
                  </Txt>
                </Pressable>
              ) : null}

              {invites.data.invited_by ? (
                <View
                  style={{
                    width: 1,
                    alignSelf: 'stretch',
                    marginVertical: 2,
                    backgroundColor: tc('rgba(232,236,231,0.1)', 'line'),
                  }}
                />
              ) : null}

              <Pressable
                onPress={() => setBuildersOpen(true)}
                accessibilityRole="link"
                accessibilityLabel={`Added ${invites.data.invited_count} ${invites.data.invited_count === 1 ? 'builder' : 'builders'}`}
                style={({ pressed }) => ({
                  flex: invites.data?.invited_by ? undefined : 1,
                  flexShrink: 0,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: invites.data?.invited_by ? 'flex-end' : 'space-between',
                  gap: 4,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Txt size={13} weight={700} style={{ textDecorationLine: 'underline' }}>
                  Added {invites.data.invited_count}{' '}
                  {invites.data.invited_count === 1 ? 'builder' : 'builders'}
                </Txt>
                {!invites.data.invited_by ? (
                  <Ionicons name="chevron-forward" size={16} color={tc(MUTED, 'fg')} />
                ) : null}
              </Pressable>
            </View>
          ) : null}

          {socials.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {socials.map(([key, handle]) => (
                <SocialTile
                  key={key}
                  id={key}
                  onPress={() => void openLink(socialUrl(key, handle))}
                />
              ))}
            </View>
          ) : null}

          {!isBlocked ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={message}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  flex: 1,
                  height: 46,
                  borderRadius: 23,
                  backgroundColor: tc(htg.verified, 'bg'),
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <Txt size={15} weight={700} color={tc(htg.verifiedInk, 'fg')}>
                  Message
                </Txt>
              </Pressable>
              <Pressable
                onPress={share}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  height: 46,
                  paddingHorizontal: 18,
                  borderRadius: 23,
                  borderWidth: 1,
                  borderColor: tc('rgba(232,236,231,0.2)', 'line'),
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Txt size={15} weight={600}>
                  Share
                </Txt>
              </Pressable>
            </View>
          ) : null}

          <View
            style={{
              flexDirection: 'row',
              gap: 20,
              borderBottomWidth: 1,
              borderBottomColor: tc('rgba(232,236,231,0.1)', 'line'),
              marginTop: 4,
            }}
          >
            <TabLabel
              label={`Answers · ${activity.data?.answers ?? 0}`}
              on={tab === 'answers'}
              onPress={() => setTab('answers')}
            />
            <TabLabel
              label={`Questions asked · ${activity.data?.questions_asked ?? 0}`}
              on={tab === 'questions'}
              onPress={() => setTab('questions')}
            />
          </View>

          {tab === 'answers' ? (
            answers.data?.length ? (
              answers.data.map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() =>
                    router.push({ pathname: '/group/[id]', params: { id: a.group_id } })
                  }
                  style={{
                    padding: 13,
                    borderRadius: 16,
                    backgroundColor: tc('#171A18', 'bg'),
                    gap: 7,
                  }}
                >
                  {a.question ? (
                    <Txt
                      font="mono"
                      size={11.5}
                      weight={600}
                      lh={1.35}
                      color={tc(MUTED, 'fg')}
                      numberOfLines={2}
                    >
                      {a.question}
                    </Txt>
                  ) : null}
                  <Txt size={14.5} lh={1.42} numberOfLines={5}>
                    {a.body}
                  </Txt>
                </Pressable>
              ))
            ) : (
              <Placeholder
                title={mine ? 'No answers yet' : 'Nothing to read yet'}
                body={
                  mine
                    ? 'Answer today\u2019s question in your group. Your answers show here for founders who can read that day.'
                    : 'Answers show here once you\u2019ve both answered the same day, or they\u2019re in a group you can peek.'
                }
              />
            )
          ) : questions.data?.length ? (
            questions.data.map((q) => (
              <View
                key={q.id}
                style={{
                  padding: 13,
                  borderRadius: 16,
                  backgroundColor: tc('#171A18', 'bg'),
                  gap: 7,
                }}
              >
                <Txt
                  font="mono"
                  size={11.5}
                  weight={600}
                  color={q.status === 'picked' ? tc(htg.yours, 'fg') : tc(MUTED, 'fg')}
                >
                  {q.status === 'picked' ? `PICKED · ${q.group_label}` : q.group_label}
                </Txt>
                <Txt size={14.5} lh={1.42}>
                  {q.text}
                </Txt>
              </View>
            ))
          ) : (
            <Placeholder
              title="No questions yet"
              body={
                mine
                  ? 'Suggest tomorrow\u2019s question from your group. The group votes and the top one gets asked.'
                  : 'Questions they suggest in groups you share show up here.'
              }
            />
          )}
        </ScrollView>
      )}
      <Sheet
        visible={buildersOpen}
        onClose={() => setBuildersOpen(false)}
        onClosed={afterSheet.flush}
      >
        <View style={{ gap: 14 }}>
          <View style={{ gap: 3 }}>
            <Txt size={18} weight={700}>
              Added {invites.data?.invited_count ?? 0}{' '}
              {(invites.data?.invited_count ?? 0) === 1 ? 'builder' : 'builders'}
            </Txt>
            <Txt size={13.5} color={tc(MUTED, 'fg')}>
              Founders invited to htg.chat by {p?.name || 'this founder'}
            </Txt>
          </View>

          {invites.data?.invited.length ? (
            <View style={{ gap: 8 }}>
              {invites.data.invited.map((founder) => (
                <InvitedBuilderRow
                  key={founder.id}
                  founder={founder}
                  onPress={() => {
                    setBuildersOpen(false);
                    if (founder.id !== userIdParam) {
                      afterSheet.later(() =>
                        router.push({ pathname: '/u/[id]', params: { id: founder.id } }),
                      );
                    }
                  }}
                />
              ))}
            </View>
          ) : (
            <Placeholder
              title="No builders added yet"
              body="Founders who join htg.chat using this invite code will show up here."
            />
          )}
        </View>
      </Sheet>
      <ReportSheet
        target={reporting ? { type: 'user', id: userIdParam } : null}
        onClose={() => setReporting(false)}
      />
    </View>
  );
}

const MUTED = '#8E968F';
const PROVIDER = { stripe: 'STRIPE', revenuecat: 'REVENUECAT', github: 'GITHUB' } as const;

const SOCIAL_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  instagram: 'logo-instagram',
  x: 'logo-x',
  tiktok: 'logo-tiktok',
  linkedin: 'logo-linkedin',
  github: 'logo-github',
};

function SocialTile({ id, onPress }: { id: string; onPress: () => void }) {
  useTheme();
  const icon = SOCIAL_ICON[id];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={socialLabel(id)}
      style={{
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: tc('#232624', 'bg'),
        borderWidth: 1,
        borderColor: tc('rgba(255,255,255,0.08)', 'line'),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {icon ? (
        <Ionicons name={icon} size={19} color={tc('#FFFFFF', 'fg')} />
      ) : (
        <Txt size={15} weight={700} color={tc('#FFFFFF', 'fg')}>
          {id === 'substack' ? 'S' : id.slice(0, 1).toUpperCase()}
        </Txt>
      )}
    </Pressable>
  );
}

function TabLabel({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      style={{
        paddingBottom: 9,
        borderBottomWidth: 2,
        borderBottomColor: on ? tc(htg.yours, 'line') : 'transparent',
        marginBottom: -1,
      }}
    >
      <Txt size={15} weight={on ? 700 : 500} color={on ? undefined : tc(MUTED, 'fg')}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Placeholder({ title, body }: { title: string; body: string }) {
  useTheme();
  return (
    <View
      style={{
        padding: 18,
        borderRadius: 16,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: tc('rgba(232,236,231,0.18)', 'line'),
        gap: 6,
      }}
    >
      <Txt size={15} weight={700}>
        {title}
      </Txt>
      <Txt size={13.5} lh={1.4} color={tc(MUTED, 'fg')}>
        {body}
      </Txt>
    </View>
  );
}

function InvitedBuilderRow({
  founder,
  onPress,
}: {
  founder: InvitedBuilder;
  onPress: () => void;
}) {
  useTheme();
  const detail = [
    founder.band_label
      ? founder.band_label.startsWith('$')
        ? `${founder.band_label} MRR`
        : founder.band_label
      : null,
    founder.product_name ? `building ${founder.product_name}` : null,
  ]
    .filter(Boolean)
    .join(' \u00B7 ');
  const stamp = listStamp(founder.joined_at ?? founder.redeemed_at);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 11,
        padding: 11,
        borderRadius: 14,
        backgroundColor: tc('#171A18', 'bg'),
        borderWidth: 1,
        borderColor: tc('rgba(232,236,231,0.08)', 'line'),
        opacity: pressed ? 0.78 : 1,
      })}
    >
      <Avatar name={founder.name} path={founder.avatar_path} seed={founder.id} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Txt size={15} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>
            {founder.name || 'Founder'}
          </Txt>
          {founder.is_official ? (
            <Ionicons name="checkmark-circle" size={14} color={tc(htg.verified, 'fg')} />
          ) : null}
        </View>
        {detail ? (
          <Txt size={12.5} color={tc(MUTED, 'fg')} numberOfLines={1}>
            {detail}
          </Txt>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {stamp ? (
          <Txt font="mono" size={11} color={tc(MUTED, 'fg')}>
            {stamp}
          </Txt>
        ) : null}
        <Ionicons name="chevron-forward" size={16} color={tc(MUTED, 'fg')} />
      </View>
    </Pressable>
  );
}
