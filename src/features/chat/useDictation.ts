import { useCallback, useEffect, useRef, useState } from 'react';

import type { ExpoSpeechRecognitionModuleType } from 'expo-speech-recognition/build/ExpoSpeechRecognitionModule.types';

// Builds without the native module (older dev clients) keep the composer working, just without a mic.
let Speech: ExpoSpeechRecognitionModuleType | null = null;
try {
  Speech = (require('expo-speech-recognition') as { ExpoSpeechRecognitionModule: ExpoSpeechRecognitionModuleType }).ExpoSpeechRecognitionModule;
} catch {
  Speech = null;
}

const DICTATION_ERROR: Record<string, string> = {
  'audio-capture': 'No microphone input. The iOS Simulator often has none; try on a phone.',
  'language-not-supported': 'On-device dictation for English isn\u2019t downloaded. Turn on Dictation in Settings › General › Keyboard, then try again.',
  'service-not-allowed': 'Speech recognition is off. Allow it in Settings › htg.chat.',
  'not-allowed': 'Allow microphone and speech recognition in Settings to answer by voice.',
  network: 'Dictation needs its on-device model. Connect once so iOS can download it, then try again.',
  busy: 'Dictation is busy in another app. Try again in a moment.',
};

export type Dictation = {
  available: boolean;
  listening: boolean;
  seconds: number;
  error: string | null;
  start: () => Promise<void>;
  stop: () => void;
};

/**
 * On-device live transcription into an editable field (plan §6.5). Audio never
 * leaves the phone: recognition only runs where on-device models exist.
 * `onText` gets the field's text from before dictation plus the transcript so far.
 */
export function useDictation(text: string, onText: (next: string) => void): Dictation {
  const [listening, setListening] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const base = useRef('');
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    if (!Speech) return;
    const subs = [
      Speech.addListener('result', (event) => {
        const transcript = event.results[0]?.transcript ?? '';
        const joined = [base.current.trimEnd(), transcript.trim()].filter(Boolean).join(' ');
        onTextRef.current(joined);
      }),
      Speech.addListener('end', () => setListening(false)),
      Speech.addListener('error', (event) => {
        setListening(false);
        if (event.error === 'aborted' || event.error === 'no-speech') return;
        if (__DEV__) console.log('[dictation]', event.error, event.message);
        setError(DICTATION_ERROR[event.error] ?? 'Voice stopped. Try again, or type your answer.');
      }),
    ];
    return () => {
      subs.forEach((s) => s.remove());
      Speech?.abort();
    };
  }, []);

  useEffect(() => {
    if (!listening) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [listening]);

  const start = useCallback(async () => {
    if (!Speech) return;
    setError(null);
    const permission = await Speech.requestPermissionsAsync();
    if (!permission.granted) {
      setError('Allow microphone and speech recognition in Settings to answer by voice.');
      return;
    }
    if (!Speech.supportsOnDeviceRecognition()) {
      setError('Voice answers need on-device dictation, which this phone doesn\u2019t have.');
      return;
    }
    base.current = text;
    Speech.start({
      lang: 'en-US',
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      addsPunctuation: true,
      iosTaskHint: 'dictation',
    });
    setListening(true);
  }, [text]);

  const stop = useCallback(() => {
    Speech?.stop();
  }, []);

  return { available: !!Speech, listening, seconds, error, start, stop };
}
