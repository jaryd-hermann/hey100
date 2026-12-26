import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Avatar } from '@/components/ui/Avatar';
import { OptionSheet } from '@/components/ui/OptionSheet';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { showActionSheet } from '@/lib/actionSheet';
import { ME_KEY, useMe } from '@/features/account/useMe';
import { useBandLabel, useCategories } from '@/features/onboarding/useReference';
import {
  changePrimaryCategory,
  joinCategoryGroup,
  leaveGroup,
  MY_GROUPS_KEY,
  profileError,
  rejoinGroup,
  useActivity,
  useJoinableGroups,
  useMyGroupList,
  type MyGroup,
} from '@/features/profile/api';
import { confirmLeave } from '@/features/profile/confirmLeave';
import { BackHeader, Row, Section } from '@/features/profile/Rows';
import { formatMrr } from '@/features/revenue/api';
import { publicUrl } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';

const PROVIDER = { stripe: 'STRIPE', revenuecat: 'REVENUECAT', github: 'GITHUB' } as const;

/** [ME] Your profile: what others see, edit rows, activity and your groups. */
export default function MyProfile() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const me = useMe();
  const groups = useMyGroupList();
  const joinable = useJoinableGroups();
  const categories = useCategories();
  const activity = useActivity(me.data?.profile.id);
  const band = useBandLabel(me.data?.band_id);
  const [categorySheet, setCategorySheet] = useState(false);

  const profile = me.data?.profile;
  const product = me.data?.product;
  const revenue = me.data?.revenue;
  const changesLeft = me.data?.entitlements.category_changes_left ?? 0;
  const categoryLabel =
    categories.data?.find((cat) => cat.slug === product?.category)?.label ?? null;
  const secondLabel =
    categories.data?.find((cat) => cat.slug === product?.category_2)?.label ?? null;

  const refreshGroups = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ME_KEY }),
      queryClient.invalidateQueries({ queryKey: MY_GROUPS_KEY }),
      queryClient.invalidateQueries({ queryKey: ['group'] }),
    ]);

  const run = (action: Promise<unknown>, done: string) =>
    action
      .then(refreshGroups)
      .then(() => toast(done))
      .catch((e: Error) => toast(profileError(e.message)));

  const changeCategory = () => {
    if (changesLeft <= 0) {
      Alert.alert(
        'No changes left',
        'You can change your category twice a month. Try again next month.',
      );
      return;
    }
    setCategorySheet(true);
  };

  const confirmCategory = (label: string) => {
    const pick = (categories.data ?? []).find((cat) => cat.label === label);
    if (!pick || pick.slug === product?.category) return;
    Alert.alert(
      `Switch to ${pick.label}?`,
      `If your band has a ${pick.label} group you\u2019ll move into it. ${changesLeft} of 2 changes left this month.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Switch',
          onPress: () =>
            void changePrimaryCategory(pick.slug)
              .then(async (r) => {
                await refreshGroups();
                toast(r.moved ? `Moved to ${r.label}` : `Category is now ${pick.label}`);
              })
              .catch((e: Error) => toast(profileError(e.message))),
        },
      ],
    );
  };

  const groupActions = (g: MyGroup) => {
    if (!g.active) {
      if (!g.can_rejoin) {
        Alert.alert('Can\u2019t rejoin', 'That group isn\u2019t in your band anymore.');
        return;
      }
      void run(rejoinGroup(g.group_id), `Back in ${g.label}`);
      return;
    }
    showActionSheet(
      {
        title: g.label,
        options: ['Open', 'Leave group', 'Cancel'],
        destructiveButtonIndex: 1,
        cancelButtonIndex: 2,
      },
      (index) => {
        if (index === 0) router.push({ pathname: '/group/[id]', params: { id: g.group_id } });
        if (index === 1)
          confirmLeave(g.label, () => void run(leaveGroup(g.group_id), `Left ${g.label}`));
      },
    );
  };

  const joinAnother = () => {
    const list = joinable.data ?? [];
    if (!list.length) {
      Alert.alert('Nothing to join yet', 'Categories open up as your band grows.');
      return;
    }
    showActionSheet(
      {
        title: 'Join another category',
        options: [...list.map((g) => `${g.label} · ${g.member_count}`), 'Cancel'],
        cancelButtonIndex: list.length,
      },
      (index) => {
        const g = list[index];
        if (g) void run(joinCategoryGroup(g.group_id), `Joined ${g.label}`);
      },
    );
  };

  if (!profile) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const verified = revenue?.status === 'verified';
  const revenueLine = revenue
    ? verified
      ? `${band ?? ''} · ${PROVIDER[revenue.provider]} \u2713`
      : revenue.status === 'disconnected'
        ? 'Disconnected'
        : 'Needs attention'
    : 'Not connected';

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader
        title="Profile"
        right={
          <Pressable
            onPress={() => router.push('/settings')}
            hitSlop={10}
            accessibilityLabel="Settings"
          >
            <Glyph source={glyphs.cog} size={22} color={c.ink} />
          </Pressable>
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30, gap: 22 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Pressable
            onPress={() => router.push('/me/edit/about')}
            accessibilityLabel="Edit photo and name"
          >
            <Avatar
              name={profile.name}
              path={profile.avatar_path}
              seed={profile.id}
              size={76}
              ring={tc(htg.yours, 'bg')}
              ringWidth={2.5}
            />
            <View
              style={{
                position: 'absolute',
                right: -3,
                bottom: -3,
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: tc('#FFFFFF', 'bg'),
                borderWidth: 2,
                borderColor: c.bg,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="pencil" size={13} color={tc('#111111', 'fg')} />
            </View>
          </Pressable>
          <View style={{ flex: 1, gap: 7, alignItems: 'flex-start' }}>
            <Txt font="mono" size={22} weight={700} tracking={-0.6} numberOfLines={1}>
              {profile.name || 'You'}
            </Txt>
            <View
              style={{
                paddingHorizontal: 10,
                height: 26,
                borderRadius: 13,
                justifyContent: 'center',
                backgroundColor: verified ? tc(htg.yours, 'bg') : c.raised,
              }}
            >
              <Txt
                font="mono"
                size={12}
                weight={700}
                color={verified ? onYours(htg.yoursInk) : c.ink}
              >
                {revenueLine}
              </Txt>
            </View>
          </View>
          <Pressable
            onPress={() => router.push({ pathname: '/u/[id]', params: { id: profile.id } })}
            hitSlop={6}
            style={{
              paddingHorizontal: 14,
              height: 32,
              borderRadius: 16,
              justifyContent: 'center',
              borderWidth: 1.5,
              borderColor: tc('rgba(232,236,231,0.35)', 'line'),
            }}
          >
            <Txt size={13} weight={700}>
              Preview
            </Txt>
          </Pressable>
        </View>

        <Section title="Product">
          <Row
            left={
              product?.icon_path ? (
                <Image
                  source={{ uri: publicUrl('product-icons', product.icon_path) }}
                  style={{ width: 36, height: 36, borderRadius: 9 }}
                />
              ) : (
                <View
                  style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: c.raised }}
                />
              )
            }
            label={product?.name ?? 'Add your product'}
            sub={product?.one_liner || null}
            onPress={() => router.push('/me/edit/product')}
          />
          <Row
            icon="grid-outline"
            label="Category"
            value={categoryLabel}
            sub={`${secondLabel ? `Also ${secondLabel} · ` : ''}${changesLeft} of 2 changes left this month`}
            onPress={changeCategory}
          />
        </Section>

        <Section title="About">
          <Row
            icon="person-outline"
            label="Name, bio and socials"
            sub={profile.bio || null}
            onPress={() => router.push('/me/edit/about')}
          />
          <Row
            icon="cash-outline"
            label="Revenue"
            value={verified && revenue?.mrr_cents != null ? formatMrr(revenue.mrr_cents) : null}
            sub={revenueLine}
            onPress={() => router.push('/settings')}
          />
        </Section>

        <Section title="Activity">
          <Row
            icon="chatbubble-outline"
            label="Answers"
            value={String(activity.data?.answers ?? 0)}
          />
          <Row
            icon="help-circle-outline"
            label="Questions asked"
            value={`${activity.data?.questions_asked ?? 0} · ${activity.data?.questions_picked ?? 0} picked`}
          />
        </Section>

        <Section
          title="Your groups"
          footer="Leaving a group hides it until you rejoin. Your placement doesn\u2019t change."
        >
          {(groups.data ?? []).map((g) => (
            <Row
              key={g.group_id}
              icon={g.is_primary ? 'star' : 'people-outline'}
              label={g.label}
              sub={`${g.is_primary ? 'Primary · ' : ''}${g.member_count} members${g.active ? '' : ' · you left'}`}
              value={g.active ? null : 'Rejoin'}
              onPress={() => groupActions(g)}
            />
          ))}
          <Row icon="add-circle-outline" label="Join another category" onPress={joinAnother} />
        </Section>
      </ScrollView>
      <OptionSheet
        visible={categorySheet}
        onClose={() => setCategorySheet(false)}
        title={`Primary category · ${changesLeft} of 2 changes left`}
        options={(categories.data ?? []).map((cat) => cat.label)}
        selected={categoryLabel ? [categoryLabel] : []}
        single
        onToggle={(label) => setTimeout(() => confirmCategory(label), 450)}
      />
    </View>
  );
}
