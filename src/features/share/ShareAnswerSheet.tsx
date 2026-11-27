import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Switch, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { shareLink } from '@/lib/links';
import { getSupabase } from '@/lib/supabase';
import { htg } from '@/theme/tokens';

type Preview = {
  band_label: string;
  question: string;
  body: string;
  name: string | null;
  product_name: string | null;
};
type Target = 'x' | 'linkedin' | 'story' | 'copy';

const MUTED = '#8E968F';

/** [C4] Share your own answer as a card. The image is rendered by the web page (/a/[id]/image). */
export function ShareAnswerSheet({
  messageId,
  onClose,
}: {
  messageId: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const [identity, setIdentity] = useState(true);
  const [busy, setBusy] = useState<Target | null>(null);
  const preview = useQuery({
    queryKey: ['share-preview', messageId],
    enabled: !!messageId,
    queryFn: async () => {
      const { data, error } = await getSupabase()!.rpc('answer_share_preview', {
        p_message: messageId!,
      });
      if (error) throw error;
      return data as unknown as Preview | null;
    },
  });
  const p = preview.data;

  const go = async (target: Target) => {
    if (!messageId || busy) return;
    setBusy(target);
    try {
      const { data: id, error } = await getSupabase()!.rpc('create_answer_share', {
        p_message: messageId,
        p_show_identity: identity,
      });
      if (error || !id) throw error ?? new Error('failed');
      const url = shareLink(id);
      const text = p
        ? `${p.band_label} founders were asked: ${p.question}`
        : 'My answer on htg.chat';
      if (target === 'copy') {
        await Clipboard.setStringAsync(url);
        toast('Link copied');
      } else if (target === 'x') {
        await Linking.openURL(
          `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
        );
      } else if (target === 'linkedin') {
        await Linking.openURL(
          `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
        );
      } else {
        const dir = new Directory(Paths.cache, 'share');
        dir.create({ idempotent: true });
        const file = await File.downloadFileAsync(
          `${url}/image?format=story`,
          new File(dir, `${id}-story.png`),
          { idempotent: true },
        );
        await Sharing.shareAsync(file.uri, {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: 'Share to your Story',
        });
      }
    } catch {
      toast('Couldn\u2019t share that. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet visible={!!messageId} onClose={onClose}>
      <View style={{ gap: 16 }}>
        <Txt font="mono" size={20} weight={500} tracking={-0.6}>
          Share your answer
        </Txt>

        {!p ? (
          <ActivityIndicator color={MUTED} style={{ marginVertical: 40 }} />
        ) : (
          <View style={{ backgroundColor: htg.yours, borderRadius: 22, padding: 18, gap: 12 }}>
            <Txt font="mono" size={10.5} weight={700} tracking={1.2} color="#111">
              {`${p.band_label.toUpperCase()} FOUNDERS WERE ASKED`}
            </Txt>
            <Txt font="mono" size={17} weight={500} lh={1.25} tracking={-0.5} color="#111">
              {p.question}
            </Txt>
            <View style={{ backgroundColor: '#FFFFFF', borderRadius: 14, padding: 12 }}>
              <Txt size={14} lh={1.4} color="#111" numberOfLines={6}>
                {`\u201C${p.body}\u201D`}
              </Txt>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Txt size={12.5} weight={700} color="#111">
                {identity ? [p.name, p.product_name].filter(Boolean).join(' \u00B7 ') : ''}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                <Txt font="mono" size={13} weight={700} color="#111">
                  HTG
                </Txt>
                <View
                  style={{ backgroundColor: htg.verified, borderRadius: 4, paddingHorizontal: 4 }}
                >
                  <Txt font="mono" size={13} weight={700} color="#111">
                    .CHAT
                  </Txt>
                </View>
              </View>
            </View>
          </View>
        )}

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingVertical: 4,
          }}
        >
          <Txt size={15} weight={600}>
            Show my name and product
          </Txt>
          <Switch
            value={identity}
            onValueChange={setIdentity}
            trackColor={{ true: htg.verified, false: '#3A403C' }}
          />
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <TargetButton label="X" icon="logo-x" busy={busy === 'x'} onPress={() => void go('x')} />
          <TargetButton
            label="LinkedIn"
            icon="logo-linkedin"
            busy={busy === 'linkedin'}
            onPress={() => void go('linkedin')}
          />
          <TargetButton
            label="Story"
            icon="logo-instagram"
            busy={busy === 'story'}
            onPress={() => void go('story')}
          />
          <TargetButton
            label="Copy link"
            icon="link"
            busy={busy === 'copy'}
            onPress={() => void go('copy')}
          />
        </View>

        <Txt size={12.5} color={MUTED} lh={1.4}>
          Only your own answer. Other members&rsquo; answers never leave the group.
        </Txt>
      </View>
    </Sheet>
  );
}

function TargetButton({
  label,
  icon,
  busy,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        alignItems: 'center',
        gap: 7,
        width: 76,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: '#232825',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {busy ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Ionicons name={icon} size={24} color="#FFFFFF" />
        )}
      </View>
      <Txt size={12} weight={600} color="#C9CEC8">
        {label}
      </Txt>
    </Pressable>
  );
}
