import { useRouter } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { AvatarStack } from '@/components/ui/AvatarStack';
import { Btn } from '@/components/ui/Btn';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { useAfterDismiss } from '@/lib/afterDismiss';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

import type { PendingGroup } from './usePendingGroup';
import { tc } from '@/theme/color';

const AVATAR = 44;

/** A group you unlocked that hasn't opened: who's waiting, how many more it needs, and where you are meanwhile (D49, D52). */
export function PendingGroupSheet({
  group: p,
  visible,
  onClose,
}: {
  group: PendingGroup | null;
  visible: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { c } = useTheme();
  const afterSheet = useAfterDismiss();
  if (!p) return null;
  const n = p.waiting_for;
  const holding = p.holding;

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={afterSheet.flush}>
      <View style={{ gap: 18, paddingBottom: 6, alignItems: 'center' }}>
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            borderWidth: 2,
            borderColor: tc(htg.yours, 'line'),
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 6,
          }}
        >
          <Glyph source={glyphs.unlock} size={30} color={tc(htg.yours, 'fg')} />
        </View>
        <View style={{ gap: 6, alignItems: 'center' }}>
          <Txt size={22} weight={700} center>
            {p.label}
          </Txt>
          <Txt size={15} weight={700} color={tc(htg.yours, 'fg')} center>
            {n} more needed until unlocked
          </Txt>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <AvatarStack people={p.waiting} size={AVATAR} ring={c.surface} />
          {Array.from({ length: n }, (_, i) => (
            <View
              key={i}
              style={{
                width: AVATAR,
                height: AVATAR,
                borderRadius: AVATAR / 2,
                marginLeft: p.waiting.length || i ? -AVATAR * 0.32 : 0,
                borderWidth: 2,
                borderStyle: 'dashed',
                borderColor: tc('rgba(255,255,0,0.55)', 'line'),
                backgroundColor: c.surface,
              }}
            />
          ))}
        </View>

        {holding ? (
          <Txt size={14.5} muted center lh={1.4} style={{ paddingHorizontal: 12 }}>
            In the meantime, you&rsquo;re in the {holding.title} group chat.
          </Txt>
        ) : null}

        {holding ? (
          <Btn
            label={`Go to ${holding.title}`}
            variant="accent"
            full
            onPress={() => {
              afterSheet.later(() =>
                router.push({ pathname: '/group/[id]', params: { id: holding.group_id } }),
              );
              onClose();
            }}
          />
        ) : (
          <Btn label="Got it" variant="surface" full onPress={onClose} />
        )}
      </View>
    </Sheet>
  );
}
