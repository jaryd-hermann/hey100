import { BlurView } from 'expo-blur';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Identicon } from '@/components/ui/Identicon';
import { Txt } from '@/components/ui/Txt';
import { useRefreshMe } from '@/features/account/useMe';
import type { PendingGroup } from '@/features/chat/usePendingGroup';
import { AnimatedTitle } from '@/features/onboarding/AnimatedTitle';
import { StepButton, StepScreen } from '@/features/onboarding/StepScreen';
import { placementError, usePlacement, type Placement } from '@/features/onboarding/usePlacement';
import { formatXp } from '@/features/revenue/api';

const INK = '#111111';
const YELLOW = '#FFFF00';
const MUTED = '#8E968F';

/** Stand-in answers under the blur. They are never real answers, so nothing leaks. */
const TEASER = [
  { seed: 'teaser-a', text: 'Paid Reddit ads. Clicks were cheap, trials were junk.' },
  { seed: 'teaser-b', text: 'Product Hunt relaunches. Spike, then nothing.' },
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
        footer={
          <StepButton step="placed" label="Try again" onPress={() => void placement.refetch()} />
        }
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

  if (p.pending) return <PendingPlaced p={p} pending={p.pending} onNext={() => void next()} />;

  const founders = `${p.member_count} ${p.member_count === 1 ? 'founder' : 'founders'}`;
  const suffix = groupSuffix(p.label, p.band_label);
  const attached = suffix.startsWith(',') ? ',' : '';
  const words = suffix.replace(/^,/, '').trim().split(/\s+/).filter(Boolean);

  return (
    <StepScreen
      step="placed"
      back={false}
      title={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 8 }}>
          <TitleText text="You're in " startIndex={0} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BandSticker label={p.band_label} startIndex={10} />
            <TitleText
              text={words.length ? `${attached} ` : `${attached}.`}
              startIndex={10 + p.band_label.length}
            />
          </View>
          {words.map((word, i) => {
            const prefixLen =
              10 +
              p.band_label.length +
              (words.length ? attached.length + 1 : attached.length + 1) +
              words.slice(0, i).reduce((sum, w) => sum + w.length + 1, 0);
            return (
              <TitleText
                key={`${word}-${i}`}
                text={`${word}${i === words.length - 1 ? '.' : ' '}`}
                startIndex={prefixLen}
              />
            );
          })}
        </View>
      }
      footer={
        <StepButton
          step="placed"
          label="See their answers"
          icon={glyphs.unlock}
          onPress={() => void next()}
        />
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -4 }}>
        <AvatarStack people={p.members} size={40} ring="#FFFFFF" ringWidth={1.5} />
        <Txt size={14.5} weight={600} color={INK}>
          {founders}
        </Txt>
      </View>

      <View
        style={{
          backgroundColor: '#0E100F',
          borderRadius: 22,
          borderWidth: 3,
          borderColor: INK,
          padding: 14,
          gap: 6,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: 4,
            paddingBottom: 4,
          }}
        >
          <Txt font="mono" size={10.5} weight={600} color={MUTED} tracking={1}>
            {p.above.length ? 'ABOVE YOU' : 'TOP BAND'}
          </Txt>
          <Txt font="mono" size={10.5} weight={600} color={MUTED} tracking={1}>
            COMBINED XP
          </Txt>
        </View>
        {p.above.map((band) => (
          <View
            key={band.band_id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              height: 42,
              paddingHorizontal: 12,
              borderRadius: 12,
              backgroundColor: '#000000',
              borderWidth: 1,
              borderColor: 'rgba(232,236,231,0.14)',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, width: 112 }}>
              <Glyph source={glyphs.lockSolid} size={14} color="#FFFFFF" />
              <Txt font="mono" size={14} weight={600} color="#FFFFFF" numberOfLines={1}>
                {band.label}
              </Txt>
            </View>
            <Txt size={12} color={MUTED} style={{ flex: 1 }}>
              {band.founders} {band.founders === 1 ? 'founder' : 'founders'}
            </Txt>
            <Txt font="mono" size={13} weight={600} color="#C9CEC8">
              {band.combined_mrr_estimated ? '~' : ''}
              {formatXp(band.combined_mrr_cents)}
            </Txt>
          </View>
        ))}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            height: 48,
            paddingHorizontal: 12,
            borderRadius: 12,
            backgroundColor: YELLOW,
            borderWidth: 2,
            borderColor: INK,
          }}
        >
          <Txt
            font="mono"
            size={14}
            weight={700}
            color={INK}
            numberOfLines={1}
            style={{ width: 112 }}
          >
            {p.band_label}
          </Txt>
          <Txt size={12} weight={600} color={INK} style={{ flex: 1 }}>
            you · {founders}
          </Txt>
          <Txt font="mono" size={14} weight={700} color={INK}>
            {p.combined_mrr_estimated ? '~' : ''}
            {formatXp(p.combined_mrr_cents)}
          </Txt>
        </View>
      </View>

      <QuestionCard text={p.today_question} />

      <View style={{ marginTop: -4 }}>
        <View style={{ gap: 6, opacity: 0.7 }}>
          {TEASER.map((answer) => (
            <View key={answer.seed} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Identicon seed={answer.seed} size={22} />
              <View
                style={{
                  flexShrink: 1,
                  paddingVertical: 7,
                  paddingHorizontal: 11,
                  backgroundColor: INK,
                  borderRadius: 14,
                  borderTopLeftRadius: 4,
                }}
              >
                <Txt size={12.5} color="#FFFFFF">
                  {answer.text}
                </Txt>
              </View>
            </View>
          ))}
        </View>
        <BlurView
          intensity={14}
          tint="light"
          style={{ position: 'absolute', top: -4, left: -4, right: -4, bottom: -4 }}
        />
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              height: 30,
              paddingHorizontal: 12,
              borderRadius: 15,
              backgroundColor: '#FFFFFF',
              borderWidth: 2,
              borderColor: INK,
              justifyContent: 'center',
            }}
          >
            <Txt size={12} weight={700} color={INK}>
              {p.answers_today > 0
                ? `${p.answers_today} ${p.answers_today === 1 ? 'answer' : 'answers'} today`
                : 'Answer to unlock'}
            </Txt>
          </View>
        </View>
      </View>
    </StepScreen>
  );
}

/**
 * Your band's group isn't open yet: you unlocked it, it opens at `min_members`
 * founders (we push you), and meanwhile you're in the holding group `p`.
 */
function PendingPlaced({
  p,
  pending,
  onNext,
}: {
  p: Placement;
  pending: PendingGroup;
  onNext: () => void;
}) {
  const founders = `${p.member_count} ${p.member_count === 1 ? 'founder' : 'founders'}`;
  const words = [...(pending.category_label ? [pending.category_label] : []), 'group.'];
  return (
    <StepScreen
      step="placed"
      back={false}
      title={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 8 }}>
          <TitleText text="You unlocked the " startIndex={0} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BandSticker label={pending.band_label} startIndex={17} />
            <TitleText text=" " startIndex={17 + pending.band_label.length} />
          </View>
          {words.map((word, i) => {
            const prefixLen =
              17 +
              pending.band_label.length +
              1 +
              words.slice(0, i).reduce((sum, w) => sum + w.length + 1, 0);
            return (
              <TitleText
                key={`${word}-${i}`}
                text={`${word}${i === words.length - 1 ? '' : ' '}`}
                startIndex={prefixLen}
              />
            );
          })}
        </View>
      }
      footer={<StepButton step="placed" label="Continue" onPress={onNext} />}
    >
      <Txt size={16} weight={500} color={INK} lh={1.35} style={{ marginTop: -4 }}>
        It opens when {pending.min_members} founders are in. We&rsquo;ll let you know.
      </Txt>

      <View
        style={{
          backgroundColor: '#0E100F',
          borderRadius: 22,
          borderWidth: 3,
          borderColor: INK,
          padding: 14,
          gap: 6,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            height: 42,
            paddingHorizontal: 12,
            borderRadius: 12,
            backgroundColor: '#000000',
            borderWidth: 1,
            borderColor: 'rgba(232,236,231,0.14)',
          }}
        >
          <Glyph source={glyphs.lockSolid} size={14} color="#FFFFFF" />
          <Txt
            font="mono"
            size={14}
            weight={600}
            color="#FFFFFF"
            numberOfLines={1}
            style={{ flex: 1 }}
          >
            {pending.title}
          </Txt>
          <Txt font="mono" size={10.5} weight={600} color={MUTED} tracking={1}>
            {`WAITING FOR ${pending.waiting_for} MORE`}
          </Txt>
        </View>
        <Txt
          font="mono"
          size={10.5}
          weight={600}
          color={MUTED}
          tracking={1}
          style={{ paddingHorizontal: 4, paddingTop: 6 }}
        >
          IN THE MEANTIME
        </Txt>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            minHeight: 48,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: YELLOW,
            borderWidth: 2,
            borderColor: INK,
          }}
        >
          <Txt size={14} weight={700} color={INK} style={{ flex: 1 }}>
            Join {p.label}
          </Txt>
          <AvatarStack people={p.members} size={26} ring={YELLOW} ringWidth={1.5} />
          <Txt size={12} weight={600} color={INK}>
            {founders}
          </Txt>
        </View>
      </View>

      <QuestionCard text={p.today_question} />
    </StepScreen>
  );
}

function BandSticker({ label, startIndex = 0 }: { label: string; startIndex?: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    anim.setValue(0);
    const run = Animated.timing(anim, {
      toValue: 1,
      duration: 280,
      delay: startIndex * 22,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [anim, label, startIndex]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });

  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [{ translateY }, { scale }],
        backgroundColor: '#FFFFFF',
        borderWidth: 3,
        borderColor: INK,
        borderRadius: 7,
        paddingHorizontal: 5,
        shadowColor: INK,
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: 5 },
      }}
    >
      <TitleText text={label} startIndex={startIndex} />
    </Animated.View>
  );
}

function QuestionCard({ text }: { text: string | null }) {
  return (
    <View
      style={{
        backgroundColor: '#FFFFFF',
        borderRadius: 18,
        borderWidth: 2,
        borderColor: INK,
        paddingVertical: 13,
        paddingHorizontal: 15,
        gap: 5,
        shadowColor: INK,
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <Txt font="mono" size={10.5} weight={600} color="#5B625C" tracking={1}>
        TODAY'S QUESTION
      </Txt>
      <Txt font="mono" size={15} weight={500} color={INK} lh={1.3} tracking={-0.4}>
        {text ?? "Today's question drops at 8am. Answer it to unlock everyone else's."}
      </Txt>
    </View>
  );
}

function TitleText({ text, startIndex = 0 }: { text: string; startIndex?: number }) {
  return (
    <AnimatedTitle text={text} color={INK} size={32} tracking={-1.5} lh={1.1} startIndex={startIndex} />
  );
}

/** "$5–10k · Mobile" → " Mobile". Small bands start as one mixed group, so the category isn't assumed. */
function groupSuffix(label: string, band: string): string {
  const rest = label
    .replace(band, '')
    .replace(/^\s*·\s*/, '')
    .trim();
  if (!rest) return '';
  return rest === 'All' ? ', all categories' : ` ${rest}`;
}
