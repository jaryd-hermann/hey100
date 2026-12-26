import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { blockerText, copyInvite, shareInvite, useMyInvites } from '@/features/invites/api';
import { BackHeader } from '@/features/profile/Rows';
import { htg } from '@/theme/tokens';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const MUTED = '#8E968F';

/** [C5] Your code, credits earned (D6: +3 peeks per founder who joins) and who came in. */
export default function Invite() {
  useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const invites = useMyInvites();
  const d = invites.data;
  const joined = d?.people.filter((p) => p.joined_at) ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: tc('#0E100F', 'bg') }}>
      <BackHeader title="Invite" />
      <ScrollView
        contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: insets.bottom + 30 }}
      >
        <View style={{ gap: 8 }}>
          <Txt font="mono" size={26} weight={500} tracking={-1}>
            Bring a founder in.
          </Txt>
          <Txt size={14.5} color={tc(MUTED, 'fg')} lh={1.45}>
            htg.chat is founder-invite only. They&rsquo;re placed by their own revenue, and you both
            get {d?.credits_per_join ?? 3} free peeks into groups above you once they join. No cap,
            and they never expire.
          </Txt>
        </View>

        {!d ? (
          <ActivityIndicator color={tc(MUTED, 'fg')} style={{ marginVertical: 30 }} />
        ) : (
          <>
            {d.blocker ? (
              <View
                style={{
                  borderRadius: 22,
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: tc('rgba(232,236,231,0.11)', 'line'),
                  padding: 18,
                  gap: 10,
                }}
              >
                <Txt font="mono" size={11} weight={700} tracking={1.2} color={tc(MUTED, 'fg')}>
                  YOUR INVITE CODE IS LOCKED
                </Txt>
                <Txt size={15} weight={600} lh={1.4}>
                  {blockerText(d.blocker)}
                </Txt>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: tc(htg.yours, 'bg'),
                  borderRadius: 22,
                  padding: 18,
                  gap: 14,
                }}
              >
                <Txt font="mono" size={11} weight={700} tracking={1.2} color={onYours()}>
                  YOUR INVITE CODE
                </Txt>
                <Txt
                  font="mono"
                  size={30}
                  weight={700}
                  tracking={1}
                  color={onYours()}
                  selectable
                >
                  {d.code ?? '—'}
                </Txt>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => void shareInvite(d.code)}
                    style={({ pressed }) => ({
                      flex: 1,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: tc('#111', 'bg'),
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <Txt size={15} weight={700} color={tc('#FFFFFF', 'fg')}>
                      Share link
                    </Txt>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (!d.code) return;
                      void copyInvite(d.code, 'code');
                      toast('Code copied');
                    }}
                    style={({ pressed }) => ({
                      width: 96,
                      height: 46,
                      borderRadius: 23,
                      borderWidth: 1.5,
                      borderColor: tc('#111', 'line'),
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <Txt size={15} weight={700} color={tc('#111', 'fg')}>
                      Copy
                    </Txt>
                  </Pressable>
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Stat label="JOINED" value={String(joined.length)} />
              <Stat label="PEEKS EARNED" value={`+${d.credits_earned}`} />
              <Stat label="PEEKS LEFT" value={String(d.credits_left)} />
            </View>

            <View style={{ gap: 8 }}>
              <Txt font="mono" size={11} weight={600} tracking={1} color={tc(MUTED, 'fg')}>
                {d.people.length ? `${joined.length} JOINED` : 'NOBODY YET'}
              </Txt>
              {!d.people.length ? (
                <Txt size={14} color={tc(MUTED, 'fg')} lh={1.45}>
                  Founders who sign up with your code show up here, with a Joined tag once
                  they&rsquo;re placed.
                </Txt>
              ) : (
                <View
                  style={{
                    borderRadius: 18,
                    backgroundColor: tc('#171A18', 'bg'),
                    overflow: 'hidden',
                  }}
                >
                  {d.people.map((p, i) => (
                    <View
                      key={p.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingHorizontal: 14,
                        paddingVertical: 12,
                        borderTopWidth: i ? 1 : 0,
                        borderTopColor: tc('rgba(232,236,231,0.08)', 'line'),
                      }}
                    >
                      <Avatar name={p.name} path={p.avatar_path} seed={p.id} size={36} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Txt size={15} weight={600} numberOfLines={1}>
                          {p.name?.split(' ')[0] || 'Founder'}
                        </Txt>
                        <Txt size={12.5} color={tc(MUTED, 'fg')} numberOfLines={1}>
                          {[
                            p.product_name,
                            p.joined_at ? p.band_label : 'Signed up, not placed yet',
                          ]
                            .filter(Boolean)
                            .join(' \u00B7 ')}
                        </Txt>
                      </View>
                      <View
                        style={{
                          height: 26,
                          paddingHorizontal: 10,
                          borderRadius: 13,
                          justifyContent: 'center',
                          backgroundColor: p.joined_at
                            ? tc(htg.verified, 'bg')
                            : tc('#232825', 'bg'),
                        }}
                      >
                        <Txt
                          size={12}
                          weight={700}
                          color={p.joined_at ? tc('#111', 'fg') : tc('#C9CEC8', 'fg')}
                        >
                          {p.joined_at ? 'Joined' : 'Invited'}
                        </Txt>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  useTheme();
  return (
    <View
      style={{
        flex: 1,
        borderRadius: 16,
        backgroundColor: tc('#171A18', 'bg'),
        padding: 12,
        gap: 4,
      }}
    >
      <Txt font="mono" size={20} weight={700}>
        {value}
      </Txt>
      <Txt font="mono" size={9.5} weight={600} tracking={0.8} color={tc(MUTED, 'fg')}>
        {label}
      </Txt>
    </View>
  );
}
