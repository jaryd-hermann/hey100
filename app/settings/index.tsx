import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { confirmDeleteAccount, logOut } from '@/features/account/accountActions';
import { ME_KEY, useMe, type Me } from '@/features/account/useMe';
import { useBlockedIds } from '@/features/chat/api';
import { DevPill } from '@/features/dev/ui';
import { useThreads } from '@/features/dms/api';
import { useBandLabel } from '@/features/onboarding/useReference';
import { disconnectRevenue, profileError } from '@/features/profile/api';
import { BackHeader, Row, Section, ToggleRow } from '@/features/profile/Rows';
import { formatMrr } from '@/features/revenue/api';
import { APP_ICONS, chooseAppIcon, savedAppIcon } from '@/lib/appIcon';
import { openLegal } from '@/lib/legal';
import { manageSubscriptions, restorePurchases, storeAccountLabel } from '@/lib/purchases';
import { getSupabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';

const PLAN_NAME = { none: 'No plan', member: 'Member', pro: 'Pro', ultimate: 'Ultimate' } as const;
const PROVIDER = { stripe: 'Stripe', revenuecat: 'RevenueCat', github: 'GitHub' } as const;

function peekLine(me: Me): string {
  const e = me.entitlements;
  const credits = e.peek_credits
    ? ` + ${e.peek_credits} invite ${e.peek_credits === 1 ? 'credit' : 'credits'}`
    : '';
  if (me.plan === 'ultimate') return 'Unlimited peeks and eavesdropping';
  if (me.plan === 'pro')
    return `${Math.max(0, e.weekly_peeks_total - e.weekly_peeks_used)} of ${e.weekly_peeks_total} peeks left this week${credits}`;
  return e.peek_credits
    ? `${e.peek_credits} peek ${e.peek_credits === 1 ? 'credit' : 'credits'} from invites`
    : 'Peek into groups above with Pro';
}

/** [SET] Settings. Delete account, report/block tools and legal stay reachable on every plan. */
export default function Settings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c, name: theme, setTheme } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const me = useMe();
  const threads = useThreads();
  const blocked = useBlockedIds();
  const band = useBandLabel(me.data?.revenue?.band_id);
  const [restoring, setRestoring] = useState(false);
  const [appIcon, setAppIcon] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    void savedAppIcon().then(setAppIcon, () => setAppIcon(null));
  }, []);

  const pickIcon = (native: string | null) => {
    if (native === appIcon) return;
    const prev = appIcon;
    setAppIcon(native);
    chooseAppIcon(native).catch((e: Error) => {
      setAppIcon(prev);
      toast(e.message || 'Could not change the icon.');
    });
  };

  const m = me.data;
  if (!m) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const prefs = m.notification_prefs;
  const revenue = m.revenue;
  const jaryd = threads.data?.find((t) => t.other.is_official);

  const updateProfile = async (patch: {
    notification_prefs?: Record<string, boolean | string>;
    show_exact_mrr?: boolean;
  }) => {
    queryClient.setQueryData<Me | null>([...ME_KEY, m.profile.id], (prev) =>
      prev
        ? {
            ...prev,
            profile: {
              ...prev.profile,
              ...(patch.show_exact_mrr != null ? { show_exact_mrr: patch.show_exact_mrr } : null),
            },
            notification_prefs:
              (patch.notification_prefs as Record<string, boolean>) ?? prev.notification_prefs,
          }
        : prev,
    );
    const { error } = await getSupabase()!.from('profiles').update(patch).eq('id', m.profile.id);
    if (error) toast('Could not save. Try again.');
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  };

  const setPref = (key: string, value: boolean) =>
    void updateProfile({ notification_prefs: { ...prefs, [key]: value } });

  const restore = async () => {
    setRestoring(true);
    const result = await restorePurchases();
    setRestoring(false);
    if ('message' in result) Alert.alert('Restore failed', result.message);
    else if (!result.plan)
      Alert.alert('Nothing to restore', `No active htg.chat subscription on this ${storeAccountLabel()}.`);
    else {
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      toast(`Restored ${PLAN_NAME[result.plan]}`);
    }
  };

  const reconnect = () =>
    router.push({ pathname: '/onboarding/revenue', params: { reconnect: '1' } });

  const disconnect = () =>
    Alert.alert(
      'Disconnect revenue?',
      'We delete your key now. You keep your band for 7 days; after that your groups pause until you reconnect.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: () =>
            void disconnectRevenue()
              .then(() => queryClient.invalidateQueries({ queryKey: ME_KEY }))
              .then(() => toast('Disconnected. Your key is deleted.'))
              .catch((e: Error) => toast(profileError(e.message))),
        },
      ],
    );

  const verified = revenue?.status === 'verified';
  const graceDays = revenue?.grace_until
    ? Math.max(0, Math.ceil((new Date(revenue.grace_until).getTime() - Date.now()) / 86_400_000))
    : 0;
  const revenueSub = !revenue
    ? 'Not connected'
    : verified
      ? `${PROVIDER[revenue.provider]} · ${revenue.provider === 'github' ? `${revenue.commits_90d ?? 0} commits` : formatMrr(revenue.mrr_cents)} · ${band ?? ''}`
      : revenue.status === 'disconnected'
        ? graceDays > 0
          ? `Disconnected · groups pause in ${graceDays} ${graceDays === 1 ? 'day' : 'days'}`
          : 'Disconnected · groups paused'
        : 'Verification failed';

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader title="Settings" />
      <ScrollView
        contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30, gap: 22 }}
      >
        <Section title="Plan">
          <Row
            icon="diamond-outline"
            label={PLAN_NAME[m.plan]}
            sub={peekLine(m)}
            value={m.plan === 'ultimate' ? null : 'Upgrade'}
            onPress={
              m.plan === 'ultimate'
                ? undefined
                : () =>
                    router.push({
                      pathname: '/paywall',
                      params: { upgrade: '1', plan: m.plan === 'pro' ? 'ultimate' : 'pro' },
                    })
            }
          />
          <Row
            icon="card-outline"
            label="Manage subscription"
            onPress={() => void manageSubscriptions()}
          />
          <Row
            icon="refresh-outline"
            label={restoring ? 'Restoring…' : 'Restore purchases'}
            chevron={false}
            onPress={restoring ? undefined : () => void restore()}
          />
          <Row
            icon="gift-outline"
            label="Invite a founder"
            sub="+3 peeks for every founder who joins"
            onPress={() => router.push('/invite')}
          />
        </Section>

        <Section
          title="Notifications"
          footer="Muted groups and chats never push. Turn off a type here to stop it everywhere."
        >
          <ToggleRow
            icon="sunny-outline"
            label="Daily question"
            sub="8am, your time"
            value={prefs.daily_question !== false}
            onChange={(v) => setPref('daily_question', v)}
          />
          <ToggleRow
            icon="chatbubbles-outline"
            label="Replies and reactions"
            value={prefs.replies !== false}
            onChange={(v) => setPref('replies', v)}
          />
          <ToggleRow
            icon="paper-plane-outline"
            label="Direct messages"
            value={prefs.dms !== false}
            onChange={(v) => setPref('dms', v)}
          />
          <ToggleRow
            icon="ear-outline"
            label="Groups you eavesdrop on"
            value={prefs.eavesdrop !== false}
            onChange={(v) => setPref('eavesdrop', v)}
          />
        </Section>

        <Section title="Privacy">
          {revenue?.provider !== 'github' ? (
            <ToggleRow
              icon="eye-outline"
              label="Show exact MRR"
              sub={
                m.profile.show_exact_mrr
                  ? 'Members see your exact MRR.'
                  : 'Members see your band only.'
              }
              value={Boolean(m.profile.show_exact_mrr)}
              onChange={(v) => void updateProfile({ show_exact_mrr: v })}
            />
          ) : null}
          <Row
            icon="cash-outline"
            label="Connected revenue"
            sub={revenueSub}
            value={verified ? 'Reconnect' : 'Connect'}
            onPress={reconnect}
          />
          {verified ? (
            <Row icon="unlink-outline" label="Disconnect revenue" danger onPress={disconnect} />
          ) : null}
          <Row
            icon="hand-left-outline"
            label="Blocked users"
            value={blocked.size ? String(blocked.size) : null}
            onPress={() => router.push('/settings/blocked')}
          />
        </Section>

        <Section title="Theme">
          {(['dark', 'light'] as const).map((t) => (
            <Row
              key={t}
              icon={t === 'dark' ? 'moon-outline' : 'sunny-outline'}
              label={t === 'dark' ? 'Dark' : 'Light'}
              chevron={false}
              badge={
                theme === t ? <Ionicons name="checkmark" size={18} color={c.ink} /> : undefined
              }
              onPress={theme === t ? undefined : () => setTheme(t)}
            />
          ))}
        </Section>

        <Section title="App icon">
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-around',
              paddingVertical: 16,
              paddingHorizontal: 10,
            }}
          >
            {APP_ICONS.map((icon) => {
              const on = icon.native === appIcon;
              return (
                <Pressable
                  key={icon.label}
                  onPress={() => pickIcon(icon.native)}
                  accessibilityRole="button"
                  accessibilityLabel={`${icon.label} app icon`}
                  accessibilityState={{ selected: on }}
                  style={{ alignItems: 'center', gap: 8 }}
                >
                  <View
                    style={{
                      padding: 3,
                      borderRadius: 20,
                      borderWidth: 2,
                      borderColor: on ? c.ink : 'transparent',
                    }}
                  >
                    <Image
                      source={icon.source}
                      style={{ width: 64, height: 64, borderRadius: 15 }}
                    />
                  </View>
                  <Txt size={12.5} weight={on ? 700 : 500} muted={!on}>
                    {icon.label}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </Section>

        <Section title="Support">
          {jaryd ? (
            <Row
              icon="chatbubble-ellipses-outline"
              label="Message Jaryd"
              sub="Founder of htg.chat"
              onPress={() => router.push({ pathname: '/dm/[id]', params: { id: jaryd.id } })}
            />
          ) : null}
          <Row
            icon="document-text-outline"
            label="Terms of Use"
            onPress={() => openLegal('terms')}
          />
          <Row
            icon="lock-closed-outline"
            label="Privacy Policy"
            onPress={() => openLegal('privacy')}
          />
        </Section>

        {m.profile.is_admin ? (
          <Section title="Admin">
            <Row
              icon="construct-outline"
              label="Dev mode"
              badge={<DevPill />}
              value="Open"
              onPress={() => router.push('/dev')}
            />
          </Section>
        ) : null}

        <Section>
          <Row
            icon="log-out-outline"
            label="Log out"
            chevron={false}
            onPress={() => void logOut()}
          />
          <Row icon="trash-outline" label="Delete account" danger onPress={confirmDeleteAccount} />
        </Section>

        <Txt size={12} muted center>
          htg.chat · {m.profile.id.slice(0, 8)}
        </Txt>
      </ScrollView>
    </View>
  );
}
