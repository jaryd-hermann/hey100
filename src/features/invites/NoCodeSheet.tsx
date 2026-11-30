import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Alert, Linking, Share, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { PillButton } from '@/features/auth/SignInSheet';

const INK = '#111111';
const MUTED = '#5B625C';
const JARYD = require('../../../assets/images/jaryd.jpg');
const JARYD_PHONE = '+19143836826';
const JARYD_EMAIL = 'hermannjaryd@gmail.com';
const ASK_JARYD = 'Hey Jaryd, could I get an invite code for htg.chat?';
const ASK_SOCIAL =
  'Anyone on htg.chat with a spare invite code? I\u2019d love to join the founders answering one question a day. https://htg.chat';

const open = (url: string, fallback: string) =>
  Linking.openURL(url).catch(() => Alert.alert('Couldn\u2019t open that', fallback));

/** "I don't have an invite code": ask a founder, post on social, or ask Jaryd. */
export function NoCodeSheet({
  visible,
  onClose,
  onHaveCode,
}: {
  visible: boolean;
  onClose: () => void;
  onHaveCode: () => void;
}) {
  const [askingJaryd, setAskingJaryd] = useState(false);

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={() => setAskingJaryd(false)} light>
      <View style={{ gap: 12, paddingBottom: 6 }}>
        <Txt
          font="mono"
          size={22}
          weight={500}
          color={INK}
          tracking={-0.9}
          lh={1.2}
          style={{ paddingTop: 6 }}
        >
          htg.chat is invite-only at the moment
        </Txt>
        <Txt size={15} color={INK} lh={1.45}>
          Ask a founder for their code, and you both get 3 free peeks to drop into group chats with
          founders who have more XP.
        </Txt>

        <View style={{ height: 1, backgroundColor: 'rgba(17,17,17,0.12)', marginVertical: 6 }} />
        <Txt size={13.5} weight={600} color={MUTED}>
          Don&rsquo;t know a founder, or don&rsquo;t have a code on hand?
        </Txt>

        {askingJaryd ? (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Image
                source={JARYD}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  borderWidth: 2,
                  borderColor: INK,
                }}
              />
              <Txt size={14} color={INK} lh={1.35} style={{ flex: 1 }}>
                Message Jaryd, founder of htg.chat. He&rsquo;ll send you a code.
              </Txt>
            </View>
            <PillButton
              dark
              label="Text Jaryd"
              icon={<Ionicons name="chatbubble" size={17} color="#FFFFFF" />}
              onPress={() =>
                void open(
                  `sms:${JARYD_PHONE}&body=${encodeURIComponent(ASK_JARYD)}`,
                  `Text ${JARYD_PHONE} instead.`,
                )
              }
            />
            <PillButton
              label="WhatsApp Jaryd"
              icon={<Ionicons name="logo-whatsapp" size={19} color={INK} />}
              onPress={() =>
                void open(
                  `https://wa.me/${JARYD_PHONE.replace('+', '')}?text=${encodeURIComponent(ASK_JARYD)}`,
                  `WhatsApp ${JARYD_PHONE} instead.`,
                )
              }
            />
            <PillButton
              label="Email Jaryd"
              icon={<Ionicons name="mail-outline" size={18} color={INK} />}
              onPress={() =>
                void open(
                  `mailto:${JARYD_EMAIL}?subject=${encodeURIComponent('htg.chat invite code')}&body=${encodeURIComponent(ASK_JARYD)}`,
                  `Email ${JARYD_EMAIL} instead.`,
                )
              }
            />
          </View>
        ) : (
          <PillButton
            dark
            label="Ask Jaryd, founder of htg.chat"
            icon={<Image source={JARYD} style={{ width: 24, height: 24, borderRadius: 12 }} />}
            onPress={() => setAskingJaryd(true)}
          />
        )}
        <PillButton
          label="Ask for one on social"
          icon={<Ionicons name="share-outline" size={18} color={INK} />}
          onPress={() => void Share.share({ message: ASK_SOCIAL })}
        />

        <Txt
          size={14}
          weight={600}
          color={INK}
          center
          accessibilityRole="button"
          onPress={onHaveCode}
          style={{ padding: 8 }}
        >
          I have a code
        </Txt>
      </View>
    </Sheet>
  );
}
