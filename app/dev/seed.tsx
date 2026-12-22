import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Segmented } from '@/components/ui/Segmented';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useMe } from '@/features/account/useMe';
import {
  DEV_ORANGE,
  devTools,
  seedEstimate,
  useDevStatus,
  type DevBatch,
} from '@/features/dev/api';
import { DevLabel, DevPill, Stepper } from '@/features/dev/ui';
import { BackHeader } from '@/features/profile/Rows';
import { listStamp } from '@/lib/time';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';

/** Dev mode → Seed test users. Real founders in the live database, one batch per run. */
export default function SeedUsers() {
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const me = useMe();
  const status = useDevStatus(Boolean(me.data?.profile.is_admin));

  const [target, setTarget] = useState<'mine_above' | 'mine'>('mine_above');
  const [perGroup, setPerGroup] = useState(8);
  const [days, setDays] = useState(7);
  const [dms, setDms] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const estimate = seedEstimate(perGroup, target === 'mine_above');

  const refreshAll = () => queryClient.invalidateQueries();

  const seed = async () => {
    setBusy('seed');
    try {
      const r = await devTools<{ batch: string; stats: { users: number; in_my_group: number } }>({
        action: 'seed',
        usersPerGroup: perGroup,
        days,
        dms,
        target,
      });
      toast(`Seeded ${r.stats.users} founders (${r.stats.in_my_group} in your group)`);
      await refreshAll();
    } catch (e) {
      Alert.alert('Seed failed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const wipe = (batch?: DevBatch) =>
    Alert.alert(
      batch ? `Wipe ${batch.id}?` : 'Wipe all seeded data?',
      batch
        ? `${batch.users} founders, their messages, DMs and the days they created.`
        : 'Every seeded founder, batch, day, DM and TLDR row. Your own account stays.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Wipe',
          style: 'destructive',
          onPress: () => {
            setBusy(batch?.id ?? 'all');
            void devTools<{ users: number }>({ action: 'wipe', batch: batch?.id })
              .then((r) => toast(`Removed ${r.users} founders`))
              .then(refreshAll)
              .catch((e: Error) => Alert.alert('Wipe failed', e.message))
              .finally(() => setBusy(null));
          },
        },
      ],
    );

  const batches = status.data?.batches ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader title="Seed test users" right={<DevPill />} />
      <ScrollView
        contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30, gap: 20 }}
      >
        <Txt size={14} muted lh={1.45}>
          Writes real rows to the backend, tagged with a batch id. Founders sign in and answer,
          reply, react and DM through the same calls as the app.
        </Txt>

        <View style={{ borderRadius: 18, backgroundColor: c.surface, overflow: 'hidden' }}>
          <Field label="Target groups">
            <Segmented
              value={target}
              onChange={setTarget}
              options={[
                { id: 'mine_above', label: 'Mine + 3 above' },
                { id: 'mine', label: 'Just mine' },
              ]}
            />
          </Field>
          <Field label="Users in my group" border>
            <Stepper value={perGroup} min={2} max={20} onChange={setPerGroup} />
          </Field>
          <Field label="Days of history" border>
            <Stepper value={days} min={0} max={14} onChange={setDays} />
          </Field>
          <Field label="DMs to me" sub="One open chat and one request" border>
            <Switch
              value={dms}
              onValueChange={setDms}
              trackColor={{ true: tc(htg.verified, 'bg') }}
              ios_backgroundColor={c.raised}
            />
          </Field>
        </View>
        <Txt size={12.5} muted lh={1.4} style={{ marginTop: -10, paddingHorizontal: 4 }}>
          You answered every other past day, so you can compare unlocked and locked days. One
          founder in your group skips today.
        </Txt>

        <Pressable
          disabled={!!busy}
          onPress={() => void seed()}
          style={({ pressed }) => ({
            height: 54,
            borderRadius: 27,
            backgroundColor: DEV_ORANGE,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 10,
            opacity: pressed || busy ? 0.7 : 1,
          })}
        >
          {busy === 'seed' ? <ActivityIndicator color={tc('#111', 'fg')} /> : null}
          <Txt size={16} weight={700} color={tc('#111', 'fg')}>
            {busy === 'seed' ? 'Seeding… about 30s' : `Seed ~${estimate} users`}
          </Txt>
        </Pressable>

        <View style={{ gap: 10 }}>
          <DevLabel>Active batches</DevLabel>
          {status.isLoading ? (
            <ActivityIndicator color={c.muted} />
          ) : batches.length ? (
            batches.map((b) => (
              <View
                key={b.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 16,
                  backgroundColor: c.surface,
                }}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <Txt font="mono" size={13.5} weight={700}>
                    {b.id}
                  </Txt>
                  <Txt size={12.5} muted>
                    {`${b.users} users · ${b.groups} new groups · ${b.stats.days ?? 0} days · ${listStamp(b.created_at)}`}
                  </Txt>
                </View>
                <Pressable
                  disabled={!!busy}
                  onPress={() => wipe(b)}
                  style={{
                    height: 32,
                    paddingHorizontal: 14,
                    borderRadius: 16,
                    borderWidth: 1.5,
                    borderColor: c.danger,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {busy === b.id ? (
                    <ActivityIndicator size="small" color={c.danger} />
                  ) : (
                    <Txt size={13} weight={700} color={c.danger}>
                      Wipe
                    </Txt>
                  )}
                </Pressable>
              </View>
            ))
          ) : (
            <Txt size={13.5} muted style={{ paddingHorizontal: 4 }}>
              No batches.
            </Txt>
          )}
          {status.data?.stray_users ? (
            <Txt size={12.5} muted style={{ paddingHorizontal: 4 }}>
              {`${status.data.stray_users} seeded founders aren\u2019t in a batch (CLI seed). Wipe all removes them.`}
            </Txt>
          ) : null}
        </View>

        <Pressable
          disabled={!!busy}
          onPress={() => wipe()}
          style={({ pressed }) => ({
            height: 50,
            borderRadius: 25,
            borderWidth: 1.5,
            borderColor: c.danger,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 8,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          {busy === 'all' ? <ActivityIndicator color={c.danger} /> : null}
          <Txt size={15} weight={700} color={c.danger}>
            Wipe all seeded data
          </Txt>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Field({
  label,
  sub,
  border,
  children,
}: {
  label: string;
  sub?: string;
  border?: boolean;
  children: React.ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        minHeight: 58,
        paddingVertical: 10,
        borderTopWidth: border ? 1 : 0,
        borderTopColor: c.line,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={15.5}>{label}</Txt>
        {sub ? (
          <Txt size={12.5} muted>
            {sub}
          </Txt>
        ) : null}
      </View>
      {children}
    </View>
  );
}
