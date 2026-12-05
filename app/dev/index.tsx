import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Segmented } from '@/components/ui/Segmented';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import { usePendingGroup } from '@/features/chat/usePendingGroup';
import { devClearAnswer, devMockPendingGroup, devPeekPool, devResetPeeks, devSetPlan, devTools, useDevStatus, type TriggerKind } from '@/features/dev/api';
import { ActionChip, DevLabel, DevPill, DevWarning } from '@/features/dev/ui';
import { BackHeader, Row, Section } from '@/features/profile/Rows';
import { useTheme } from '@/theme/ThemeProvider';

const TRIGGERS: { kind: TriggerKind; label: string }[] = [
  { kind: 'reply_to_my_answer', label: 'Reply to my answer' },
  { kind: 'incoming_dm', label: 'Incoming DM' },
  { kind: 'group_chatter', label: 'Group activity' },
  { kind: 'group_above_answers', label: 'Group above answers' },
  { kind: 'weekly_tldr', label: 'Weekly TLDR' },
];

/** Dev mode (D28). Admin accounts only; every control writes real rows the app reads through normal gating. */
export default function DevMode() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const me = useMe();
  const admin = Boolean(me.data?.profile.is_admin);
  const status = useDevStatus(admin);
  const pending = usePendingGroup();

  if (!me.data) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  if (!admin) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <BackHeader title="Dev mode" />
        <Txt muted center style={{ marginTop: 40 }}>
          Admin accounts only.
        </Txt>
      </View>
    );
  }

  const run = async (work: () => Promise<string | void>, done?: string) => {
    try {
      const message = await work();
      await queryClient.invalidateQueries();
      toast(message || done || 'Done');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Failed');
    }
  };

  const e = me.data.entitlements;
  const peeksLeft = me.data.plan === 'ultimate' ? 'Unlimited' : String(Math.max(0, e.weekly_peeks_total - e.weekly_peeks_used) + e.peek_credits);
  const seeded = (status.data?.batches ?? []).reduce((n, b) => n + b.users, 0) + (status.data?.stray_users ?? 0);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader title="Dev mode" right={<DevPill />} />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30, gap: 22 }}>
        <DevWarning>Only visible to admin accounts. Seeded founders are real rows in the live database, tracked by batch. Wipe them before App Review.</DevWarning>

        <Section title="Test data">
          <Row
            icon="people-outline"
            label="Seed test users"
            sub={status.isLoading ? 'Checking…' : seeded ? `${seeded} seeded founders in ${status.data?.batches.length ?? 0} ${status.data?.batches.length === 1 ? 'batch' : 'batches'}` : 'None yet'}
            onPress={() => router.push('/dev/seed')}
          />
          <Row
            icon="hourglass-outline"
            label="Mock pending group"
            sub={pending.data ? `On · ${pending.data.title}, waiting for ${pending.data.waiting_for} more. Tap to remove.` : 'Off · a group you unlocked that hasn\u2019t opened yet. Tap to show it in Chats.'}
            onPress={() =>
              void run(
                () => devMockPendingGroup(!pending.data),
                pending.data ? 'Mock pending group removed' : 'Mock pending group is in Chats',
              )
            }
          />
        </Section>

        <View style={{ gap: 10 }}>
          <DevLabel>Simulate as</DevLabel>
          <Segmented
            value={me.data.plan === 'none' ? 'member' : me.data.plan}
            onChange={(plan) => void run(() => devSetPlan(plan), `You're on ${plan[0].toUpperCase()}${plan.slice(1)}`)}
            options={[
              { id: 'member', label: 'Member' },
              { id: 'pro', label: 'Pro' },
              { id: 'ultimate', label: 'Ultimate' },
            ]}
          />
          <Txt size={12.5} muted lh={1.4} style={{ paddingHorizontal: 4 }}>
            Sets your plan in the database. A real purchase or restore puts it back.
          </Txt>
        </View>

        <View style={{ gap: 10 }}>
          <DevLabel>{`Your state · peeks left ${peeksLeft}`}</DevLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <ActionChip icon="lock-closed-outline" label="Not answered today" onRun={() => run(devClearAnswer, 'Today\u2019s answer removed. The room is locked again.')} />
            <ActionChip icon="eye-outline" label="Reset weekly peeks" onRun={() => run(() => devResetPeeks(0), 'Weekly peeks reset')} />
            <ActionChip icon="gift-outline" label="+3 peek credits" onRun={() => run(() => devResetPeeks(e.peek_credits + 3), '3 peek credits added')} />
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <DevLabel>Peek Pool</DevLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <ActionChip icon="checkmark-circle-outline" label="Make me eligible" onRun={() => run(() => devPeekPool('eligible'))} />
            <ActionChip icon="eye-outline" label="Seed peeks" onRun={() => run(() => devPeekPool('activity'))} />
            <ActionChip icon="calendar-outline" label="Weekly recap" onRun={() => run(() => devPeekPool('recap'))} />
            <ActionChip icon="refresh-outline" label="Reset Peek Pool" onRun={() => run(() => devPeekPool('reset'))} />
          </View>
          <Txt size={12.5} muted lh={1.4} style={{ paddingHorizontal: 4 }}>
            Works in your primary group. Seed peeks needs seeded founders below you; they get test renewals so peeks have value.
          </Txt>
        </View>

        <View style={{ gap: 10 }}>
          <DevLabel>Trigger</DevLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {TRIGGERS.map((t) => (
              <ActionChip key={t.kind} icon="flash-outline" label={t.label} onRun={() => run(async () => (await devTools<{ message: string }>({ action: 'trigger', kind: t.kind })).message)} />
            ))}
          </View>
          <Txt size={12.5} muted lh={1.4} style={{ paddingHorizontal: 4 }}>
            Seeded founders act through the same calls as the app, so pushes, unread counts and gating behave for real.
          </Txt>
        </View>
      </ScrollView>
    </View>
  );
}
