import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { setEavesdrop, type GroupState } from '@/features/chat/api';
import { htg } from '@/theme/tokens';

const PERKS = [
  'Follow their chat with full history',
  'Their insights in your TLDR',
  'Ask questions against their answers',
  'Alerts when they answer',
];

/** [P3] Eavesdrop explainer + confirm (Ultimate). Also where you stop. */
export function EavesdropSheet({
  state: s,
  visible,
  onClose,
  onChanged,
}: {
  state: GroupState;
  visible: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = s.peek?.state === 'eavesdropping';
  const ultimate = s.peek?.plan === 'ultimate';
  const band = s.label.split(' · ')[0];
  const slide = useRef(new Animated.Value(Dimensions.get('window').height)).current;

  useEffect(() => {
    if (!visible) return;
    slide.setValue(Dimensions.get('window').height);
    Animated.spring(slide, {
      toValue: 0,
      useNativeDriver: true,
      damping: 22,
      stiffness: 220,
    }).start();
  }, [slide, visible]);

  const confirm = async () => {
    if (!ultimate) {
      onClose();
      router.push({ pathname: '/paywall', params: { upgrade: '1', plan: 'ultimate' } });
      return;
    }
    setBusy(true);
    try {
      await setEavesdrop(s.group_id, !on);
      await onChanged();
      toast(on ? 'Stopped eavesdropping' : `Eavesdropping on ${s.label}`);
      onClose();
    } catch {
      toast('Couldn\u2019t update eavesdropping. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0.62)', 'rgba(0,0,0,0.85)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View
        style={{
          transform: [{ translateY: slide }],
          backgroundColor: htg.eavesdrop,
          borderTopLeftRadius: 26,
          borderTopRightRadius: 26,
          borderTopWidth: 3,
          borderColor: '#111111',
          paddingHorizontal: 22,
          paddingTop: 10,
          paddingBottom: insets.bottom + 14,
          gap: 14,
        }}
      >
        <View
          style={{
            alignSelf: 'center',
            width: 36,
            height: 5,
            borderRadius: 3,
            backgroundColor: 'rgba(255,255,255,0.4)',
          }}
        />
        <View
          style={{
            alignSelf: 'flex-start',
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: '#111111',
          }}
        >
          <Txt font="mono" size={10} weight={700} color="#FFFFFF" tracking={1}>
            ULTIMATE
          </Txt>
        </View>
        <Txt font="mono" size={28} weight={600} color="#FFFFFF" tracking={-1.2} lh={1.1}>
          {on ? `Eavesdropping on ${band}.` : `Eavesdrop on ${band}.`}
        </Txt>
        <View style={{ gap: 10 }}>
          {PERKS.map((perk) => (
            <View key={perk} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: '#111111',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="checkmark" size={15} color="#FFFFFF" />
              </View>
              <Txt size={15} weight={700} color="#FFFFFF" style={{ flex: 1 }}>
                {perk}
              </Txt>
            </View>
          ))}
        </View>
        <Txt size={12.5} color="rgba(255,255,255,0.9)">
          Still read-only. They see a peek count, never who.
        </Txt>
        <Pressable
          onPress={confirm}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => ({
            marginTop: 18,
            height: 56,
            borderRadius: 28,
            backgroundColor: '#111111',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed || busy ? 0.85 : 1,
          })}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Txt size={16} weight={700} color="#FFFFFF">
              {!ultimate
                ? 'Get Ultimate to eavesdrop'
                : on
                  ? 'Stop eavesdropping'
                  : 'Start eavesdropping'}
            </Txt>
          )}
        </Pressable>
        <Txt
          size={14.5}
          weight={600}
          color="#FFFFFF"
          center
          onPress={onClose}
          suppressHighlighting
          style={{ paddingVertical: 4 }}
        >
          Not now
        </Txt>
      </Animated.View>
    </Modal>
  );
}
