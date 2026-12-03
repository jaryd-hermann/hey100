import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { Pressable, View } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';

import {
  getGroupNotify,
  groupNotifyKey,
  setGroupNotify,
  type GroupNotify,
  type NotifyMode,
} from './api';

const OPTIONS: {
  mode: NotifyMode;
  title: string;
  body: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    mode: 'stream',
    title: 'Streaming',
    body: 'A push for every new answer and message today, as it happens.',
    icon: 'flash',
  },
  {
    mode: 'digest',
    title: 'Digest',
    body: 'One roundup of what you missed, at most every 3 hours between 9am and 9pm.',
    icon: 'layers',
  },
];

/** [G8] How this group notifies you (D46). Polls and today's question always push. */
export function NotifyModeCard({ groupId }: { groupId: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = groupNotifyKey(groupId);
  const q = useQuery({ queryKey: key, queryFn: () => getGroupNotify(groupId) });
  const n = q.data;
  if (!n) return null;

  const choose = async (mode: NotifyMode) => {
    if (mode === n.mode && n.chosen) return;
    const prev = n;
    queryClient.setQueryData<GroupNotify>(key, { ...n, mode, chosen: true });
    try {
      await setGroupNotify(groupId, mode);
    } catch {
      queryClient.setQueryData(key, prev);
      toast('Could not update. Try again.');
    }
  };

  return (
    <View style={{ gap: 8 }}>
      <Txt font="mono" size={10.5} weight={600} color="#8E968F" tracking={1}>
        NOTIFICATIONS
      </Txt>
      <View style={{ gap: 8, opacity: n.muted ? 0.45 : 1 }}>
        {OPTIONS.map((o) => {
          const on = n.mode === o.mode;
          return (
            <Pressable
              key={o.mode}
              onPress={() => void choose(o.mode)}
              disabled={n.muted}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: n.muted }}
              accessibilityLabel={`${o.title}. ${o.body}`}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 14,
                borderRadius: 16,
                borderWidth: 1.5,
                borderColor: on ? htg.yours : 'rgba(232,236,231,0.12)',
                backgroundColor: pressed ? '#1C201E' : '#0E100F',
              })}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  backgroundColor: on ? htg.yours : '#232825',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name={o.icon} size={20} color={on ? '#111111' : '#FFFFFF'} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Txt size={15.5} weight={700} color="#FFFFFF">
                    {o.title}
                  </Txt>
                  {n.recommended === o.mode ? (
                    <View
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 7,
                        backgroundColor: '#00FF00',
                      }}
                    >
                      <Txt font="mono" size={9} weight={700} color="#0020A1">
                        RECOMMENDED
                      </Txt>
                    </View>
                  ) : null}
                </View>
                <Txt size={13} color="#A3AAA4" lh={1.35}>
                  {o.body}
                </Txt>
              </View>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  borderWidth: 2,
                  borderColor: on ? htg.yours : '#5E655F',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {on ? (
                  <View
                    style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: htg.yours }}
                  />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Txt size={12.5} muted lh={1.35}>
        {n.muted
          ? 'This group is muted, so neither sends. Unmute below to turn them back on.'
          : n.recommended === 'stream'
            ? 'Recommended for groups under 6 founders. New polls and today\u2019s question always notify you.'
            : 'Recommended for groups of 6 or more founders. New polls and today\u2019s question always notify you.'}
      </Txt>
    </View>
  );
}
