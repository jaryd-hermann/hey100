import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import type { CameraView as CameraViewType } from 'expo-camera';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  StatusBar,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { htg } from '@/theme/tokens';

import { videoAttachment, type Attachment } from './attachments';
import { camera } from './nativeMedia';

/** Seconds. Postgres refuses video notes over 65 s. */
export const VIDEO_NOTE_MAX = 60;

const RED = '#FF3B30';
const RING = 5;

type Phase = 'checking' | 'denied' | 'idle' | 'recording' | 'review';

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Telegram-style round video message: record in a circle, preview on loop, send. DMs only. */
export function VideoNoteRecorder({
  visible,
  onClose,
  onSend,
  onError,
}: {
  visible: boolean;
  onClose: () => void;
  onSend: (note: Attachment) => void;
  onError: (code: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 48, 320);
  const cam = camera();
  const ref = useRef<CameraViewType>(null);
  const [phase, setPhase] = useState<Phase>('checking');
  const [deniedWhat, setDeniedWhat] = useState<'camera' | 'microphone'>('camera');
  const [ready, setReady] = useState(false);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [mirror, setMirror] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState<{ uri: string; durationMs: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const startedAt = useRef(0);
  const sendWhenDone = useRef(false);
  const discardWhenDone = useRef(false);

  const reset = useCallback(() => {
    setClip(null);
    setElapsed(0);
    setMuted(false);
    sendWhenDone.current = false;
    discardWhenDone.current = false;
  }, []);

  useEffect(() => {
    if (!visible) return;
    reset();
    setReady(false);
    setFacing('front');
    if (!cam) {
      onClose();
      onError('camera_unavailable');
      return;
    }
    setPhase('checking');
    void (async () => {
      const c = await cam.Camera.requestCameraPermissionsAsync().catch(() => null);
      if (!c?.granted) {
        setDeniedWhat('camera');
        setPhase('denied');
        return;
      }
      const m = await cam.Camera.requestMicrophonePermissionsAsync().catch(() => null);
      if (!m?.granted) {
        setDeniedWhat('microphone');
        setPhase('denied');
        return;
      }
      setPhase('idle');
    })();
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const t = setInterval(() => setElapsed(Date.now() - startedAt.current), 100);
    return () => clearInterval(t);
  }, [phase]);

  const finish = async (uri: string, durationMs: number) => {
    if (discardWhenDone.current) {
      reset();
      return;
    }
    if (sendWhenDone.current) {
      await send({ uri, durationMs });
      return;
    }
    setClip({ uri, durationMs });
    setPhase('review');
  };

  const record = async () => {
    if (!ref.current || !ready || phase !== 'idle') return;
    reset();
    startedAt.current = Date.now();
    setPhase('recording');
    try {
      const result = await ref.current.recordAsync({ maxDuration: VIDEO_NOTE_MAX, codec: 'avc1' });
      const durationMs = Math.min(VIDEO_NOTE_MAX * 1000, Date.now() - startedAt.current);
      if (!result?.uri) throw new Error('no_recording');
      await finish(result.uri, durationMs);
    } catch (e) {
      console.warn('[video note] record', e);
      setPhase('idle');
      if (!discardWhenDone.current) onError('recording_failed');
    }
  };

  const stop = () => {
    if (phase === 'recording') ref.current?.stopRecording();
  };

  const send = async (take = clip) => {
    if (!take || preparing) return;
    setPreparing(true);
    try {
      const att = await videoAttachment({
        uri: take.uri,
        durationMs: take.durationMs,
        name: take.uri,
      });
      if (att.kind !== 'video') return;
      onSend({ ...att, note: true });
      reset();
      setPhase('idle');
    } catch (e) {
      onError(e instanceof Error ? e.message : 'upload_failed');
    } finally {
      setPreparing(false);
    }
  };

  const close = () => {
    if (phase === 'recording') {
      discardWhenDone.current = true;
      stop();
    } else {
      reset();
    }
    setPhase('checking');
    onClose();
  };

  const discard = () => {
    if (phase === 'recording') {
      discardWhenDone.current = true;
      stop();
      setPhase('idle');
      return;
    }
    if (phase === 'review') {
      reset();
      setPhase('idle');
      return;
    }
    close();
  };

  const onSendPress = () => {
    if (phase === 'recording') {
      sendWhenDone.current = true;
      stop();
    } else if (phase === 'review') {
      void send();
    }
  };

  const shownMs = phase === 'review' ? (clip?.durationMs ?? 0) : elapsed;
  const progress = Math.min(1, shownMs / (VIDEO_NOTE_MAX * 1000));
  const ring = size + RING * 4;
  const r = (ring - RING) / 2;
  const circumference = 2 * Math.PI * r;
  const CameraView = cam?.CameraView;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
    >
      <StatusBar barStyle="light-content" />
      <BlurView intensity={60} tint="dark" style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: 'rgba(8,10,9,0.72)' }}>
          <View
            style={{
              paddingTop: insets.top + 8,
              paddingHorizontal: 14,
              height: insets.top + 52,
              justifyContent: 'center',
            }}
          >
            <Pressable
              onPress={close}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={{
                position: 'absolute',
                left: 14,
                top: insets.top + 8,
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: 'rgba(255,255,255,0.12)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
            {phase === 'recording' || phase === 'review' ? (
              <View
                style={{
                  alignSelf: 'center',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 12,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: phase === 'recording' ? RED : 'rgba(255,255,255,0.16)',
                }}
              >
                {phase === 'recording' ? (
                  <View
                    style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' }}
                  />
                ) : null}
                <Txt font="mono" size={13} weight={700} color="#FFFFFF">
                  {clock(shownMs)}
                </Txt>
              </View>
            ) : null}
          </View>

          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {phase === 'denied' ? (
              <View style={{ alignItems: 'center', gap: 14, paddingHorizontal: 36 }}>
                <Ionicons
                  name={deniedWhat === 'camera' ? 'videocam-off' : 'mic-off'}
                  size={40}
                  color="#FFFFFF"
                />
                <Txt size={17} weight={700} color="#FFFFFF" center>
                  {deniedWhat === 'camera' ? 'Camera access is off' : 'Microphone access is off'}
                </Txt>
                <Txt size={14} color="#C9CEC8" center lh={1.4}>
                  {deniedWhat === 'camera'
                    ? 'htg.chat needs the camera to record a video message. Turn it on in Settings.'
                    : 'htg.chat needs the microphone so your video message has sound. Turn it on in Settings.'}
                </Txt>
                <Pressable
                  onPress={() => void Linking.openSettings()}
                  accessibilityRole="button"
                  style={{
                    paddingHorizontal: 20,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: '#FFFFFF',
                    justifyContent: 'center',
                  }}
                >
                  <Txt size={15} weight={700} color="#111111">
                    Open Settings
                  </Txt>
                </Pressable>
              </View>
            ) : (
              <View
                style={{
                  width: ring,
                  height: ring,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Svg
                  width={ring}
                  height={ring}
                  style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}
                >
                  <Circle
                    cx={ring / 2}
                    cy={ring / 2}
                    r={r}
                    stroke="rgba(255,255,255,0.16)"
                    strokeWidth={RING}
                    fill="none"
                  />
                  <Circle
                    cx={ring / 2}
                    cy={ring / 2}
                    r={r}
                    stroke={phase === 'review' ? htg.verified : '#FFFFFF'}
                    strokeWidth={RING}
                    fill="none"
                    strokeLinecap="round"
                    strokeDasharray={`${circumference} ${circumference}`}
                    strokeDashoffset={circumference * (1 - progress)}
                  />
                </Svg>
                <View
                  style={{
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    overflow: 'hidden',
                    backgroundColor: '#111311',
                  }}
                >
                  {phase === 'review' && clip ? (
                    <NotePreview uri={clip.uri} muted={muted} />
                  ) : CameraView && phase !== 'checking' ? (
                    <CameraView
                      ref={ref}
                      style={{ flex: 1 }}
                      mode="video"
                      facing={facing}
                      mirror={mirror}
                      videoQuality="720p"
                      videoBitrate={2_500_000}
                      mute={false}
                      onCameraReady={() => setReady(true)}
                      onMountError={(e) => {
                        console.warn('[video note] camera', e.message);
                        onError('camera_unavailable');
                      }}
                    />
                  ) : (
                    <ActivityIndicator color="#FFFFFF" style={{ flex: 1 }} />
                  )}
                </View>
              </View>
            )}
            {phase === 'idle' ? (
              <Txt size={13} color="#C9CEC8" style={{ marginTop: 18 }}>
                Tap the red button to record, up to {VIDEO_NOTE_MAX} seconds.
              </Txt>
            ) : null}
          </View>

          {phase === 'idle' || phase === 'recording' ? (
            <View style={{ flexDirection: 'row', gap: 12, marginLeft: 24, marginBottom: 14 }}>
              <Pressable
                onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))}
                disabled={phase === 'recording'}
                accessibilityRole="button"
                accessibilityLabel="Flip camera"
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  backgroundColor: 'rgba(255,255,255,0.14)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: phase === 'recording' ? 0.4 : 1,
                }}
              >
                <Ionicons name="camera-reverse-outline" size={24} color="#FFFFFF" />
              </Pressable>
              {facing === 'front' ? (
                <Pressable
                  onPress={() => setMirror((m) => !m)}
                  disabled={phase === 'recording'}
                  accessibilityRole="button"
                  accessibilityLabel="Mirror video"
                  accessibilityState={{ checked: mirror }}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: mirror ? '#FFFFFF' : 'rgba(255,255,255,0.14)',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: phase === 'recording' ? 0.4 : 1,
                  }}
                >
                  <Ionicons
                    name="swap-horizontal"
                    size={24}
                    color={mirror ? '#111111' : '#FFFFFF'}
                  />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {phase !== 'denied' ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 28,
                paddingTop: 14,
                paddingBottom: insets.bottom + 18,
                borderTopWidth: 1,
                borderTopColor: 'rgba(255,255,255,0.08)',
              }}
            >
              <Pressable
                onPress={discard}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Discard"
                style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}
              >
                <Glyph source={glyphs.trash} size={28} color="#FFFFFF" />
              </Pressable>

              {phase === 'review' ? (
                <Pressable
                  onPress={() => setMuted((m) => !m)}
                  accessibilityRole="button"
                  accessibilityLabel={muted ? 'Unmute preview' : 'Mute preview'}
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 36,
                    borderWidth: 3,
                    borderColor: '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons
                    name={muted ? 'volume-mute' : 'volume-high'}
                    size={28}
                    color="#FFFFFF"
                  />
                </Pressable>
              ) : (
                <Pressable
                  onPress={phase === 'recording' ? stop : () => void record()}
                  disabled={phase === 'checking' || (phase === 'idle' && !ready)}
                  accessibilityRole="button"
                  accessibilityLabel={phase === 'recording' ? 'Stop recording' : 'Record'}
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 36,
                    borderWidth: 4,
                    borderColor: '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: phase === 'idle' && !ready ? 0.5 : 1,
                  }}
                >
                  <View
                    style={
                      phase === 'recording'
                        ? { width: 26, height: 26, borderRadius: 6, backgroundColor: RED }
                        : { width: 56, height: 56, borderRadius: 28, backgroundColor: RED }
                    }
                  />
                </Pressable>
              )}

              <Pressable
                onPress={onSendPress}
                disabled={!(phase === 'recording' || phase === 'review') || preparing}
                accessibilityRole="button"
                accessibilityLabel="Send video message"
                style={{
                  width: 52,
                  height: 52,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: phase === 'recording' || phase === 'review' ? 1 : 0.35,
                }}
              >
                {preparing ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Glyph source={glyphs.sendSolid} size={52} color={htg.verified} />
                )}
              </Pressable>
            </View>
          ) : null}
        </View>
      </BlurView>
    </Modal>
  );
}

function NotePreview({ uri, muted }: { uri: string; muted: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);
  return (
    <VideoView player={player} nativeControls={false} contentFit="cover" style={{ flex: 1 }} />
  );
}
