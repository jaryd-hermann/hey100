import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import { AvatarStack } from '@/components/ui/AvatarStack';
import { Txt } from '@/components/ui/Txt';
import { useRefreshMe } from '@/features/account/useMe';
import { StepButton, StepScreen } from '@/features/onboarding/StepScreen';
import { placementError, usePlacement } from '@/features/onboarding/usePlacement';
import { formatMrr } from '@/features/revenue/api';
import { htg } from '@/theme/tokens';

const INK = '#111111';

/** Stand-in bubbles under the blur. They are never real answers, so nothing leaks. */
const TEASER = [
  { w: '82%', h: 58 },
  { w: '64%', h: 40 },
  { w: '90%', h: 74 },
  { w: '58%', h: 40 },
] as const;

/** [R2] You're in: place the account, then show what's behind the paywall. */
export default function Placed() {
  const router = useRouter();
  const refresh = useRefreshMe();
  const placement = usePlacement({ place: true });
  const p = placement.data;

  const next = async () => {
    await refresh();
    router.replace('/paywall');
  };

  if (placement.isError || (placement.isSuccess && !p)) {
    return (
      <StepScreen
        step="placed"
        back={false}
        title="Almost there"
        subtitle={placementError(placement.error?.message)}
        footer={<StepButton step="placed" label="Try again" onPress={() => void placement.refetch()} />}
      />
    );
  }

  if (!p) {
    return (
      <StepScreen step="placed" back={false} title="Finding your group…">
        <ActivityIndicator color={INK} style={{ marginTop: 40 }} />
      </StepScreen>
    );
  }

  const founders = Math.max(p.member_count, 1);

  return (
    <StepScreen
      step="placed"
      back={false}
      title={
        <Txt font="mono" size={30} weight={500} color={INK} tracking={-1.4} lh={1.12}>
          You're in{' '}
          <Txt font="mono" size={30} weight={700} color={INK} tracking={-1.4}>
            {p.band_label}
          </Txt>
          {groupSuffix(p.label, p.band_label)}.
        </Txt>
      }
      footer={<StepButton step="placed" label="See their answers" onPress={() => void next()} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -6 }}>
        <AvatarStack people={p.members} ring={htg.yours} />
        <Txt size={14.5} weight={600} color={INK}>
          {p.member_count} {p.member_count === 1 ? 'founder' : 'founders'}
        </Txt>
      </View>

      <View style={{ backgroundColor: '#111111', borderRadius: 20, padding: 18, gap: 14 }}>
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
        <Txt font="mono" size={38} weight={700} color="#FFFFFF" tracking={-1.5}>
          {formatMrr(p.combined_mrr_cents)}
        </Txt>
        <View style={{ flexDirection: 'row', gap: 24 }}>
          <Stat label="FOUNDERS" value={String(p.member_count)} />
          <Stat label="AVG MRR" value={formatMrr(p.combined_mrr_cents / founders)} />
          <Stat label="ANSWERS TODAY" value={String(p.answers_today)} />
        </View>
      </View>

      {p.above.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Txt font="mono" size={11} weight={700} color={INK} tracking={1}>
            GROUPS ABOVE YOU
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {p.above.map((band) => (
              <View
                key={band.band_id}
                style={{
                  backgroundColor: htg.above,
                  borderColor: htg.aboveStroke,
                  borderWidth: 1.5,
                  borderRadius: 14,
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  gap: 3,
                  minWidth: 120,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="lock-closed" size={12} color="#FFFFFF" />
                  <Txt font="mono" size={13} weight={700} color="#FFFFFF">
                    {band.label}
                  </Txt>
                </View>
                <Txt size={11.5} color="#A9B0A9">
                  {band.answers_today} answers today
                </Txt>
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={{ gap: 0 }}>
        <View style={{ backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 2, borderColor: INK, padding: 16, gap: 6 }}>
          <Txt font="mono" size={11} weight={700} color="rgba(17,17,17,0.55)" tracking={1}>
            TODAY'S QUESTION
          </Txt>
          <Txt font="mono" size={17} weight={500} color={INK} lh={1.3} tracking={-0.4}>
            {p.today_question ?? "Today's question drops at 8am. Answer it to unlock everyone else's."}
          </Txt>
        </View>

        <View style={{ marginTop: 12, borderRadius: 18, overflow: 'hidden', backgroundColor: '#171A18', padding: 14, gap: 10 }}>
          {TEASER.map((bubble, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#3C3C3B' }} />
              <View style={{ width: bubble.w, height: bubble.h, borderRadius: 16, backgroundColor: htg.otherBubble }} />
            </View>
          ))}
          <BlurView intensity={30} tint="dark" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 14,
                height: 34,
                borderRadius: 17,
                backgroundColor: htg.yours,
              }}
            >
              <Ionicons name="lock-closed" size={13} color={INK} />
              <Txt size={13.5} weight={700} color={INK}>
                {p.answers_today > 0 ? `${p.answers_today} answers today` : 'Answers unlock when you answer'}
              </Txt>
            </View>
          </View>
        </View>
      </View>
    </StepScreen>
  );
}

/** "$5–10k · Mobile" → " Mobile". Small bands start as one mixed group, so the category isn't assumed. */
function groupSuffix(label: string, band: string): string {
  const rest = label.replace(band, '').replace(/^\s*·\s*/, '').trim();
  if (!rest) return '';
  return rest === 'All' ? ', all categories' : ` ${rest}`;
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
