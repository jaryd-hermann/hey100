import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { PillButton } from '@/features/auth/SignInSheet';
import {
  formatMoney,
  maxPayout,
  useBountiesBoard,
  type BountiesBoard,
} from '@/features/bounties/api';
import { blockerText, copyInvite, shareInvite, useMyInvites } from '@/features/invites/api';
import { useAfterDismiss } from '@/lib/afterDismiss';
import { useFlag } from '@/lib/flags';
import { inviteLink } from '@/lib/links';
import { htg } from '@/theme/tokens';
import { tc } from '@/theme/color';

const INK = '#111111';
const MUTED = '#5B625C';

/** [C5] quick share from the Chats header: your code, the reward (D6) and Share / Copy. */
export function InviteSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const invites = useMyInvites();
  const d = invites.data;
  const bounties = useFlag('bounties');
  const board = useBountiesBoard({ enabled: bounties });
  const afterSheet = useAfterDismiss();
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (visible) void invites.refetch();
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  // The app toast sits under the sheet's modal, so copy feedback stays in the sheet.
  const copy = (what: 'code' | 'link') => {
    if (!d?.code) return;
    void copyInvite(d.code, what);
    setCopied(what);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 1600);
  };

  const perJoin = d?.credits_per_join ?? 3;
  const joined = d?.people.filter((p) => p.joined_at).length ?? 0;
  const reward = bounties ? (
    <BountyCard
      board={board.data}
      onPress={() => {
        onClose();
        afterSheet.later(() => router.navigate('/(tabs)/bounties'));
      }}
    />
  ) : (
    <Reward perJoin={perJoin} />
  );

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={afterSheet.flush} light>
      <View style={{ gap: 16, paddingBottom: 6 }}>
        <View style={{ gap: 8, paddingTop: 6, paddingRight: 36 }}>
          <Txt font="mono" size={11} weight={700} tracking={1.2} color={tc(MUTED, 'fg')}>
            FOUNDER-INVITE ONLY
          </Txt>
          <Txt font="mono" size={22} weight={500} tracking={-0.9} color={tc(INK, 'fg')}>
            Bring a founder in.
          </Txt>
          <Txt size={15} color={tc(INK, 'fg')} lh={1.45}>
            htg.chat has no open sign-up. New founders can only join with an invite from an existing
            member, then they&rsquo;re placed by their own verified revenue.
          </Txt>
        </View>

        {!d ? (
          <ActivityIndicator color={tc(INK, 'fg')} style={{ marginVertical: 40 }} />
        ) : d.blocker ? (
          <>
            <View
              style={{
                borderRadius: 22,
                borderWidth: 2,
                borderColor: tc('rgba(17,17,17,0.2)', 'line'),
                borderStyle: 'dashed',
                paddingVertical: 22,
                paddingHorizontal: 18,
                alignItems: 'center',
                gap: 10,
              }}
            >
              <Ionicons name="lock-closed" size={22} color={tc(MUTED, 'fg')} />
              <Txt font="mono" size={10.5} weight={700} tracking={1.2} color={tc(MUTED, 'fg')}>
                YOUR INVITE CODE IS LOCKED
              </Txt>
              <Txt size={14.5} weight={600} lh={1.4} center color={tc(INK, 'fg')}>
                {blockerText(d.blocker)}
              </Txt>
            </View>
            {reward}
            {d.blocker === 'no_plan' ? (
              <PillButton
                dark
                label="See plans"
                onPress={() => {
                  onClose();
                  router.push('/paywall');
                }}
              />
            ) : null}
          </>
        ) : (
          <>
            <Pressable
              onPress={() => copy('code')}
              accessibilityRole="button"
              accessibilityLabel={`Your invite code ${d.code ?? ''}. Tap to copy.`}
              style={({ pressed }) => ({
                borderRadius: 22,
                borderWidth: 2,
                borderColor: tc(INK, 'line'),
                backgroundColor: tc(htg.yours, 'bg'),
                paddingVertical: 20,
                paddingHorizontal: 18,
                alignItems: 'center',
                gap: 8,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Txt font="mono" size={10.5} weight={700} tracking={1.2} color={tc(INK, 'fg')}>
                YOUR INVITE CODE
              </Txt>
              <Txt font="mono" size={34} weight={700} tracking={1.5} color={tc(INK, 'fg')}>
                {d.code ?? '—'}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Ionicons
                  name={copied === 'code' ? 'checkmark' : 'copy-outline'}
                  size={13}
                  color={tc(INK, 'fg')}
                />
                <Txt font="mono" size={11} weight={600} tracking={0.6} color={tc(INK, 'fg')}>
                  {copied === 'code' ? 'COPIED' : 'TAP TO COPY'}
                </Txt>
              </View>
            </Pressable>

            {reward}

            <Txt font="mono" size={11} weight={600} tracking={0.8} color={tc(MUTED, 'fg')}>
              {bounties
                ? `${joined} JOINED`
                : `${joined} JOINED \u00B7 ${d.credits_left} ${d.credits_left === 1 ? 'PEEK' : 'PEEKS'} LEFT`}
            </Txt>

            <View style={{ gap: 10 }}>
              <PillButton
                dark
                label="Share invite"
                disabled={!d.code}
                icon={<Ionicons name="share-outline" size={19} color={tc('#FFFFFF', 'fg')} />}
                onPress={() => void shareInvite(d.code)}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <PillButton
                    label={copied === 'link' ? 'Link copied' : 'Copy link'}
                    disabled={!d.code}
                    icon={
                      <Ionicons
                        name={copied === 'link' ? 'checkmark' : 'link'}
                        size={17}
                        color={tc(INK, 'fg')}
                      />
                    }
                    onPress={() => copy('link')}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <PillButton
                    label={copied === 'code' ? 'Code copied' : 'Copy code'}
                    disabled={!d.code}
                    icon={
                      <Ionicons
                        name={copied === 'code' ? 'checkmark' : 'copy-outline'}
                        size={17}
                        color={tc(INK, 'fg')}
                      />
                    }
                    onPress={() => copy('code')}
                  />
                </View>
              </View>
              {d.code ? (
                <Txt size={12} color={tc(MUTED, 'fg')} center numberOfLines={1}>
                  {inviteLink(d.code).replace(/^https?:\/\//, '')}
                </Txt>
              ) : null}
            </View>

            <Pressable
              onPress={() => {
                onClose();
                router.push('/invite');
              }}
              accessibilityRole="link"
              hitSlop={8}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                paddingVertical: 4,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Txt size={14} weight={600} color={tc(INK, 'fg')}>
                See who joined with your code
              </Txt>
              <Ionicons name="chevron-forward" size={15} color={tc(INK, 'fg')} />
            </Pressable>
          </>
        )}
      </View>
    </Sheet>
  );
}

/** D48: replaces the peeks reward while the `bounties` flag is on. */
function BountyCard({
  board,
  onPress,
}: {
  board: BountiesBoard | null | undefined;
  onPress: () => void;
}) {
  const top = board?.enabled ? maxPayout(board) : 0;
  const line = top
    ? `Get up to ${formatMoney(top)} cash for each verified founder you bring in`
    : 'Get paid cash for verified founders you bring in';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Earn bounty by inviting founders. ${line}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 18,
        backgroundColor: tc(htg.bounty, 'bg'),
        borderWidth: 2,
        borderColor: tc(INK, 'line'),
        padding: 14,
        shadowColor: '#000000',
        shadowOpacity: 1,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: pressed ? 1 : 3 },
        transform: [{ translateY: pressed ? 2 : 0 }],
      })}
    >
      <Glyph source={glyphs.coin} size={28} color={tc(htg.bountyInk, 'fg')} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt size={14.5} weight={700} lh={1.35} color={tc(htg.bountyInk, 'fg')}>
          Earn bounty by inviting founders
        </Txt>
        <Txt size={12.5} lh={1.4} color={tc(htg.bountyInk, 'fg')}>
          {line}
        </Txt>
      </View>
      <Ionicons name="chevron-forward" size={18} color={tc(htg.bountyInk, 'fg')} />
    </Pressable>
  );
}

function Reward({ perJoin }: { perJoin: number }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        borderRadius: 18,
        backgroundColor: tc('#F2F3EF', 'bg'),
        padding: 14,
      }}
    >
      <Txt font="mono" size={20} weight={700} color={tc(INK, 'fg')}>
        +{perJoin}
      </Txt>
      <View style={{ flex: 1, gap: 4 }}>
        <Txt size={14.5} weight={600} lh={1.35} color={tc(INK, 'fg')}>
          You both get +{perJoin} peeks when a founder joins with your code
        </Txt>
        <Txt size={12.5} color={tc(MUTED, 'fg')} lh={1.4}>
          Use them on groups above you. They land once that founder is placed and subscribed. No
          cap, and they never expire.
        </Txt>
      </View>
    </View>
  );
}
