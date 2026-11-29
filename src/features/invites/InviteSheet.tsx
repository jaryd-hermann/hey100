import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Btn } from '@/components/ui/Btn';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { blockerText, copyInvite, shareInvite, useMyInvites } from '@/features/invites/api';
import { inviteLink } from '@/lib/links';
import { htg } from '@/theme/tokens';

const MUTED = '#8E968F';

/** [C5] quick share from the Chats header: your code, the reward (D6) and Share / Copy. */
export function InviteSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const invites = useMyInvites();
  const d = invites.data;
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

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={{ gap: 18 }}>
        <View style={{ gap: 8, paddingRight: 36 }}>
          <Txt font="mono" size={11} weight={700} tracking={1.2} color={htg.verified}>
            FOUNDER-INVITE ONLY
          </Txt>
          <Txt font="mono" size={22} weight={500} tracking={-0.8}>
            Bring a founder in.
          </Txt>
          <Txt size={14.5} color={MUTED} lh={1.45}>
            htg.chat has no open sign-up. New founders can only join with an invite from an existing
            member, then they&rsquo;re placed by their own verified revenue.
          </Txt>
        </View>

        {!d ? (
          <ActivityIndicator color={MUTED} style={{ marginVertical: 40 }} />
        ) : d.blocker ? (
          <>
            <View
              style={{
                borderRadius: 22,
                borderWidth: 1.5,
                borderColor: 'rgba(232,236,231,0.11)',
                borderStyle: 'dashed',
                paddingVertical: 22,
                paddingHorizontal: 18,
                alignItems: 'center',
                gap: 10,
              }}
            >
              <Ionicons name="lock-closed" size={22} color={MUTED} />
              <Txt font="mono" size={10.5} weight={700} tracking={1.2} color={MUTED}>
                YOUR INVITE CODE IS LOCKED
              </Txt>
              <Txt size={14.5} weight={600} lh={1.4} center>
                {blockerText(d.blocker)}
              </Txt>
            </View>
            <Reward perJoin={perJoin} />
            {d.blocker === 'no_plan' ? (
              <Btn
                label="See plans"
                variant="accent"
                size="lg"
                full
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
                borderWidth: 1.5,
                borderColor: htg.verified,
                backgroundColor: 'rgba(0, 255, 0, 0.06)',
                paddingVertical: 20,
                paddingHorizontal: 18,
                alignItems: 'center',
                gap: 8,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <Txt font="mono" size={10.5} weight={700} tracking={1.2} color={MUTED}>
                YOUR INVITE CODE
              </Txt>
              <Txt font="mono" size={34} weight={700} tracking={1.5}>
                {d.code ?? '—'}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Ionicons
                  name={copied === 'code' ? 'checkmark' : 'copy-outline'}
                  size={13}
                  color={copied === 'code' ? htg.verified : MUTED}
                />
                <Txt
                  font="mono"
                  size={11}
                  weight={600}
                  tracking={0.6}
                  color={copied === 'code' ? htg.verified : MUTED}
                >
                  {copied === 'code' ? 'COPIED' : 'TAP TO COPY'}
                </Txt>
              </View>
            </Pressable>

            <Reward perJoin={perJoin} />

            <Txt font="mono" size={11} weight={600} tracking={0.8} color={MUTED}>
              {`${joined} JOINED \u00B7 ${d.credits_left} ${d.credits_left === 1 ? 'PEEK' : 'PEEKS'} LEFT`}
            </Txt>

            <View style={{ gap: 10 }}>
              <Btn
                label="Share invite"
                variant="accent"
                size="lg"
                full
                disabled={!d.code}
                left={<Ionicons name="share-outline" size={19} color="#0020A1" />}
                onPress={() => void shareInvite(d.code)}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn
                  label={copied === 'link' ? 'Link copied' : 'Copy link'}
                  variant="surface"
                  disabled={!d.code}
                  style={{ flex: 1 }}
                  left={
                    <Ionicons
                      name={copied === 'link' ? 'checkmark' : 'link'}
                      size={17}
                      color="#E8ECE7"
                    />
                  }
                  onPress={() => copy('link')}
                />
                <Btn
                  label={copied === 'code' ? 'Code copied' : 'Copy code'}
                  variant="surface"
                  disabled={!d.code}
                  style={{ flex: 1 }}
                  left={
                    <Ionicons
                      name={copied === 'code' ? 'checkmark' : 'copy-outline'}
                      size={17}
                      color="#E8ECE7"
                    />
                  }
                  onPress={() => copy('code')}
                />
              </View>
              {d.code ? (
                <Txt size={12} color={MUTED} center numberOfLines={1}>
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
              <Txt size={14} weight={600} color="#C9CEC8">
                See who joined with your code
              </Txt>
              <Ionicons name="chevron-forward" size={15} color="#C9CEC8" />
            </Pressable>
          </>
        )}
      </View>
    </Sheet>
  );
}

function Reward({ perJoin }: { perJoin: number }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        borderRadius: 18,
        backgroundColor: '#232825',
        padding: 14,
      }}
    >
      <Txt font="mono" size={20} weight={700} color={htg.verified}>
        +{perJoin}
      </Txt>
      <View style={{ flex: 1, gap: 4 }}>
        <Txt size={14.5} weight={600} lh={1.35}>
          You both get +{perJoin} peeks when a founder joins with your code
        </Txt>
        <Txt size={12.5} color={MUTED} lh={1.4}>
          Use them on groups above you. They land once that founder is placed and subscribed. No
          cap, and they never expire.
        </Txt>
      </View>
    </View>
  );
}
