import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { Avatar } from '@/components/ui/Avatar';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { useThreads } from '@/features/dms/api';
import { openLink } from '@/lib/openLink';

import {
  acceptErrorText,
  BOUNTY_TERMS_URL,
  formatMoney,
  multiplierLine,
  useAcceptBounty,
  type AcceptResult,
  type BountiesBoard,
  type BountyItem,
} from './api';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const INK = '#111111';
const SUB = '#5B625C';

/** [B2a] Pointers, the "Who's on this" toggle (on by default) and the required terms checkbox. */
export function AcceptSheet({
  item,
  board,
  visible,
  onClose,
  onClosed,
  onAccepted,
}: {
  item: BountyItem;
  board: BountiesBoard;
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  onAccepted: (result: AcceptResult) => void;
}) {
  useTheme();
  const toast = useToast();
  const accept = useAcceptBounty();
  const [show, setShow] = useState(true);
  const [agree, setAgree] = useState(false);
  const jaryd = useThreads().data?.find((t) => t.other.is_official)?.other;

  useEffect(() => {
    if (!visible) return;
    setShow(true);
    setAgree(false);
  }, [visible]);

  const band = item.band_label;
  const title = `Take the ${band} ${item.category_label ?? ''} bounty`.replace(/\s+/g, ' ');
  const price = formatMoney(item.reward_cents);

  const submit = async () => {
    if (!agree || accept.isPending) return;
    try {
      const result = await accept.mutateAsync({ bountyId: item.id, show, agree });
      onAccepted(result);
    } catch (error) {
      toast(acceptErrorText((error as Error).message, board.my_active));
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} light>
      <View style={{ gap: 14, paddingTop: 4 }}>
        <Txt
          font="mono"
          size={24}
          weight={500}
          tracking={-1}
          lh={1.1}
          color={tc(INK, 'fg')}
          style={{ paddingRight: 44 }}
        >
          {title}
        </Txt>
        <Step
          n={1}
          title="Think of 3 founders"
          body={`Ones doing ${band} who\u2019d actually show up and answer.`}
        />
        <Step
          n={2}
          title="Send your link directly"
          body="Personal notes convert better than public posts."
        />
        <Step
          n={3}
          title="Track every step"
          body={'You\u2019ll see each founder\u2019s progress in My bounties.'}
        />
        <Txt size={12.5} color={tc(SUB, 'fg')} lh={1.4}>
          {multiplierLine(board.multipliers)}
        </Txt>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 12,
            paddingHorizontal: 14,
            borderRadius: 14,
            backgroundColor: tc('#F2F3EF', 'bg'),
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Txt size={14} weight={600} color={tc(INK, 'fg')}>
              Show me on &ldquo;Who&rsquo;s on this&rdquo;
            </Txt>
            <Txt size={12} color={tc(SUB, 'fg')}>
              Name, product and band only
            </Txt>
          </View>
          <Switch
            value={show}
            onValueChange={setShow}
            trackColor={{ true: tc(INK, 'bg'), false: tc('#D5D8D2', 'bg') }}
            ios_backgroundColor={tc('#D5D8D2', 'bg')}
            accessibilityLabel="Show me on Who's on this"
          />
        </View>

        <Pressable
          onPress={() => setAgree((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agree }}
          style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              borderWidth: 2,
              borderColor: tc(INK, 'line'),
              backgroundColor: agree ? tc(INK, 'bg') : tc('#FFFFFF', 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {agree ? <Ionicons name="checkmark" size={15} color={tc('#FFFFFF', 'fg')} /> : null}
          </View>
          <Txt size={13} lh={1.4} color={tc(INK, 'fg')} style={{ flex: 1 }}>
            I agree to the{' '}
            <Txt
              size={13}
              color={tc(INK, 'fg')}
              accessibilityRole="link"
              onPress={() => void openLink(BOUNTY_TERMS_URL)}
              style={{ textDecorationLine: 'underline' }}
            >
              Bounty terms
            </Txt>
            . Public posts must disclose the reward.
          </Txt>
        </Pressable>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <Avatar
            name={jaryd?.name ?? 'Jaryd'}
            path={jaryd?.avatar_path}
            seed={jaryd?.id ?? 'jaryd'}
            size={24}
          />
          <Txt size={12.5} color={tc(SUB, 'fg')}>
            Jaryd will DM you a few pointers.
          </Txt>
        </View>

        <Pressable
          onPress={() => void submit()}
          disabled={!agree || accept.isPending}
          accessibilityRole="button"
          accessibilityState={{ disabled: !agree || accept.isPending }}
          style={({ pressed }) => ({
            marginTop: 6,
            height: 54,
            borderRadius: 27,
            backgroundColor: tc(INK, 'bg'),
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !agree || accept.isPending ? 0.4 : pressed ? 0.85 : 1,
          })}
        >
          <Txt size={16} weight={700} color={tc('#FFFFFF', 'fg')}>
            {accept.isPending ? 'Accepting\u2026' : `Accept \u00B7 price locked at ${price}`}
          </Txt>
        </Pressable>
      </View>
    </Sheet>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 11 }}>
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          backgroundColor: tc(INK, 'bg'),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Txt font="mono" size={12} weight={700} color={tc('#FFFFFF', 'fg')}>
          {n}
        </Txt>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Txt size={14.5} weight={700} color={tc(INK, 'fg')}>
          {title}
        </Txt>
        <Txt size={13} lh={1.38} color={tc(SUB, 'fg')}>
          {body}
        </Txt>
      </View>
    </View>
  );
}
