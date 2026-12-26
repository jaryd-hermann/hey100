import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { useRefreshMe } from '@/features/account/useMe';
import { StepButton, StickerCard } from '@/features/onboarding/StepScreen';
import { useAckBandChange, useBandChange } from '@/features/revenue/bandChange';
import { shift } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const INK = '#111111';

/** Band move from the monthly re-check: a celebration on the way up, a plain note on the way down. */
export default function BandChange() {
  useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const change = useBandChange();
  const ack = useAckBandChange();
  const refreshMe = useRefreshMe();
  const c = change.data;

  useEffect(() => {
    if (change.isFetched && !c) router.replace('/(tabs)/chats');
  }, [change.isFetched, c, router]);

  if (!c) {
    return (
      <View style={{ flex: 1, backgroundColor: shift.dark, justifyContent: 'center' }}>
        <ActivityIndicator color={tc('#FFFFFF', 'fg')} />
      </View>
    );
  }

  const up = c.direction === 'up';
  const go = async () => {
    await ack();
    void refreshMe();
    router.replace({ pathname: '/group/[id]', params: { id: c.group_id } });
  };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: up ? shift.magenta : shift.dark,
        paddingTop: insets.top + 40,
        paddingBottom: insets.bottom + 16,
        paddingHorizontal: 20,
        gap: 22,
      }}
    >
      <StatusBar style={up ? 'dark' : 'light'} />
      <Txt
        size={36}
        weight={700}
        color={up ? tc(INK, 'fg') : tc('#FFFFFF', 'fg')}
        tracking={-1}
        lh={1.05}
      >
        {up ? `You moved up to ${c.to_label}.` : 'Your group changed.'}
      </Txt>
      <Txt
        size={16}
        lh={1.4}
        color={up ? tc('rgba(17,17,17,0.7)', 'fg') : tc('rgba(255,255,255,0.7)', 'fg')}
      >
        {up && c.pending
          ? `You unlocked the ${c.pending.title} group. It opens when ${c.pending.min_members} founders are in. We'll let you know.`
          : up
            ? 'Your revenue crossed into the next band, so you have a new group of founders at your level.'
            : `Your revenue has been below ${c.from_label} for two monthly checks, so you're now with founders at ${c.to_label}.`}
      </Txt>

      <StickerCard
        style={{ gap: 14, transform: [{ rotate: up ? '-1.5deg' : '0deg' }], paddingVertical: 20 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {up ? <Glyph source={glyphs.coin} size={34} /> : null}
          <Txt
            font="mono"
            size={20}
            weight={700}
            color={tc('rgba(17,17,17,0.45)', 'fg')}
            style={{ textDecorationLine: 'line-through' }}
          >
            {c.from_label}
          </Txt>
          <Txt font="mono" size={20} weight={700} color={tc(INK, 'fg')}>
            →
          </Txt>
          <View
            style={{
              paddingHorizontal: 12,
              paddingVertical: 5,
              borderRadius: 11,
              backgroundColor: tc('#FFFF00', 'bg'),
              borderWidth: 2,
              borderColor: tc(INK, 'line'),
            }}
          >
            <Txt font="mono" size={20} weight={700} color={tc(INK, 'fg')}>
              {c.to_label}
            </Txt>
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: tc('rgba(17,17,17,0.15)', 'bg') }} />
        <Txt size={14} weight={600} color={tc(INK, 'fg')}>
          {c.pending ? 'In the meantime' : 'Your new group'}
        </Txt>
        <Txt size={20} weight={700} color={tc(INK, 'fg')}>
          {c.group_label}
        </Txt>
        <Txt size={13.5} lh={1.35} color={tc('rgba(17,17,17,0.65)', 'fg')}>
          Your DMs stay as they are, and today&rsquo;s question is waiting there.
        </Txt>
      </StickerCard>

      <View style={{ flex: 1 }} />
      <StepButton
        step={up ? 'verified' : 'you'}
        label={c.pending ? 'Go to your group' : 'Go to your new group'}
        onPress={() => void go()}
      />
    </View>
  );
}
