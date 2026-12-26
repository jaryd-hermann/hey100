import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { captureEvent } from '@/lib/analytics';
import { blockedPhrase } from '@/lib/contentFilter';
import { htg } from '@/theme/tokens';

import { AttachDrawer, type PickLoader } from './AttachDrawer';
import {
  attachmentError,
  formatDuration,
  MAX_ATTACHMENTS,
  type Attachment,
  type UploadControl,
} from './attachments';
import { useDictation } from './useDictation';
import { VideoNoteRecorder } from './VideoNoteRecorder';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

export type ComposerMode = 'answer' | 'chat' | 'thread' | 'dm';

export type ComposerProps = {
  mode: ComposerMode;
  /** Shown above the input: the question being answered, or the quoted message. */
  context?: { label: string; text: string; onClear?: () => void } | null;
  onSend: (
    body: string,
    files: Attachment[],
    opts: { alsoInGroup: boolean; upload: UploadControl },
  ) => Promise<void>;
  /** Adds Poll to the + drawer (group chat only, D45). */
  onCreatePoll?: () => void;
  /** Adds Video note to the + drawer (DMs only). */
  videoNotes?: boolean;
  /** Left of the input in chat mode: opens Ask the group [R7]. */
  onIdea?: () => void;
  /** Focused "YOUR ANSWER" sheet (answering a past day): yellow top edge, autofocus, close. */
  panel?: { onClose: () => void } | null;
  /** Small link under the input row, e.g. "Vote on questions" [R7]. */
  footer?: { label: string; onPress: () => void } | null;
  /** Optional override for the input placeholder. */
  placeholder?: string;
};

const PLACEHOLDER: Record<ComposerMode, string> = {
  answer: 'Answer today\u2019s question\u2026',
  chat: 'Message the group\u2026',
  thread: 'Reply in thread\u2026',
  dm: 'Message\u2026',
};

function attachmentKey(a: Attachment): string {
  return a.kind === 'gif' ? a.giphyId : a.uri;
}

/** [G1]/[G2] answer field and the [R5]/[G6] chat composer. */
export function Composer({
  mode,
  context,
  onSend,
  onIdea,
  onCreatePoll,
  videoNotes,
  panel,
  footer,
  placeholder,
}: ComposerProps) {
  useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [alsoInGroup, setAlsoInGroup] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [recorder, setRecorder] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const answering = mode === 'answer';
  const dictation = useDictation(text, setText);
  const usedVoice = useRef(false);
  useEffect(() => {
    if (dictation.listening) usedVoice.current = true;
  }, [dictation.listening]);
  const ready =
    (text.trim().length > 0 || files.length > 0) && !sending && !preparing && !dictation.listening;

  const pick = async (load: PickLoader) => {
    setPreparing(true);
    setError(null);
    try {
      const picked = await load();
      if (picked.length) setFiles((prev) => [...prev, ...picked].slice(0, MAX_ATTACHMENTS));
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setError(attachmentError(message) ?? 'Couldn\u2019t add that. Try again.');
    } finally {
      setPreparing(false);
    }
  };

  const deliver = async (body: string, items: Attachment[], clear: boolean) => {
    if (blockedPhrase(body)) {
      setError('That message has words we don\u2019t allow here.');
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setSending(true);
    setError(null);
    setFailed(false);
    const uploading = items.some((f) => f.kind !== 'gif');
    if (uploading) setProgress(0);
    try {
      await onSend(body, items, {
        alsoInGroup,
        upload: { signal: controller.signal, onProgress: uploading ? setProgress : undefined },
      });
      captureEvent(answering ? 'answer_posted' : 'message_sent', {
        mode,
        voice: usedVoice.current,
        media: items.length,
        media_kinds: [...new Set(items.map((f) => f.kind))].join(',') || undefined,
      });
      if (clear) {
        usedVoice.current = false;
        setText('');
        setFiles([]);
        setAlsoInGroup(true);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      if (message === 'send_cancelled') {
        // Caller cancelled before sending (e.g. confirmation dialog); keep draft silently.
      } else if (controller.signal.aborted) {
        setError(attachmentError('upload_cancelled'));
      } else {
        const offline = !message || /network|fetch|timed? ?out|offline|abort/i.test(message);
        setError(offline ? 'Not sent. Check your connection.' : message);
        setFailed(clear);
      }
    } finally {
      abort.current = null;
      setProgress(null);
      setSending(false);
    }
  };

  const send = () => (ready ? deliver(text.trim(), files, true) : Promise.resolve());

  /** Outside an answer, a GIF goes straight out on its own, like WhatsApp. */
  const gif = (item: Attachment) => {
    if (answering || sending) {
      setFiles((prev) => [...prev, item].slice(0, MAX_ATTACHMENTS));
      return;
    }
    void deliver('', [item], false);
  };

  return (
    <View
      style={{
        backgroundColor: panel ? tc('#171A18', 'bg') : tc('#0E100F', 'bg'),
        borderTopWidth: panel ? 2 : 1,
        borderTopColor: panel ? tc(htg.yours, 'line') : tc('rgba(232,236,231,0.11)', 'line'),
        borderTopLeftRadius: panel ? 22 : 0,
        borderTopRightRadius: panel ? 22 : 0,
        paddingHorizontal: 12,
        paddingTop: panel ? 14 : 10,
        paddingBottom: Math.max(insets.bottom, 10),
        gap: 8,
      }}
    >
      {panel ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
          <Txt
            font="mono"
            size={11}
            weight={700}
            color={tc(htg.yours, 'fg')}
            tracking={1}
            style={{ flex: 1 }}
          >
            YOUR ANSWER
          </Txt>
          <Pressable onPress={panel.onClose} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={18} color={tc('#8E968F', 'fg')} />
          </Pressable>
        </View>
      ) : null}
      {context ? (
        <View
          style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 4 }}
        >
          <View
            style={{
              flex: 1,
              borderLeftWidth: 3,
              borderLeftColor: tc(htg.verified, 'line'),
              paddingLeft: 8,
              gap: 2,
            }}
          >
            <Txt font="mono" size={10.5} weight={700} color={tc(htg.yours, 'fg')} tracking={1}>
              {context.label}
            </Txt>
            <Txt size={13} color={tc('#C9CEC8', 'fg')} numberOfLines={2}>
              {context.text}
            </Txt>
          </View>
          {context.onClear ? (
            <Pressable onPress={context.onClear} hitSlop={8} accessibilityLabel="Clear">
              <Ionicons name="close" size={18} color={tc('#8E968F', 'fg')} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {dictation.listening ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
          <View
            style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tc('#FF3B30', 'bg') }}
          />
          <Txt
            font="mono"
            size={11}
            weight={700}
            color={tc('#FFFFFF', 'fg')}
            tracking={1}
            style={{ flex: 1 }}
          >
            TRANSCRIBING · {Math.floor(dictation.seconds / 60)}:
            {String(dictation.seconds % 60).padStart(2, '0')}
          </Txt>
          <Pressable
            onPress={dictation.stop}
            accessibilityRole="button"
            style={{
              paddingHorizontal: 12,
              height: 28,
              borderRadius: 14,
              backgroundColor: tc('#FFFFFF', 'bg'),
              justifyContent: 'center',
            }}
          >
            <Txt size={13} weight={700} color={tc('#111', 'fg')}>
              Stop
            </Txt>
          </Pressable>
        </View>
      ) : null}

      {files.length || preparing ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 10, paddingHorizontal: 4, paddingTop: 6 }}
        >
          {files.map((file, i) => (
            <View key={attachmentKey(file)}>
              <AttachmentThumb item={file} />
              {!sending ? (
                <Pressable
                  onPress={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  accessibilityLabel="Remove attachment"
                  hitSlop={6}
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: tc('#000', 'bg'),
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="close" size={12} color={tc('#fff', 'fg')} />
                </Pressable>
              ) : null}
            </View>
          ))}
          {preparing ? (
            <View
              style={{
                width: 58,
                height: 58,
                borderRadius: 10,
                backgroundColor: tc('#232825', 'bg'),
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ActivityIndicator color={tc('#FFFFFF', 'fg')} />
            </View>
          ) : null}
        </ScrollView>
      ) : null}

      {progress !== null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
          <View
            style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: tc('#232825', 'bg') }}
          >
            <View
              style={{
                width: `${Math.round(progress * 100)}%`,
                height: 4,
                borderRadius: 2,
                backgroundColor: tc(htg.yours, 'bg'),
              }}
            />
          </View>
          <Txt font="mono" size={11} weight={700} color={tc('#8E968F', 'fg')}>
            {Math.round(progress * 100)}%
          </Txt>
          <Pressable
            onPress={() => abort.current?.abort()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cancel upload"
          >
            <Txt size={13} weight={700} color={tc(htg.yours, 'fg')}>
              Cancel
            </Txt>
          </Pressable>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        {mode === 'chat' && onIdea ? (
          <Pressable
            onPress={onIdea}
            accessibilityLabel="Ask the group tomorrow"
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: tc(htg.yours, 'bg'),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="bulb" size={18} color={onYours(htg.yoursInk)} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => setDrawer(true)}
          disabled={sending}
          accessibilityLabel="Add attachment"
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            backgroundColor: tc('#232825', 'bg'),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="add" size={22} color={tc('#FFFFFF', 'fg')} />
        </Pressable>
        <View
          style={{
            flex: 1,
            minHeight: 38,
            borderRadius: 19,
            backgroundColor: tc('#171A18', 'bg'),
            borderWidth: answering ? 1.5 : 1,
            borderColor: dictation.listening
              ? tc('#FF3B30', 'line')
              : answering
                ? tc(htg.yours, 'line')
                : tc('rgba(232,236,231,0.11)', 'line'),
            paddingLeft: 14,
            paddingRight: dictation.available ? 4 : 14,
            flexDirection: 'row',
            alignItems: 'flex-end',
          }}
        >
          <TextInput
            editable={!dictation.listening}
            value={text}
            onChangeText={(v) => {
              setText(v);
              if (error) setError(null);
            }}
            placeholder={placeholder ?? PLACEHOLDER[mode]}
            placeholderTextColor={tc('#8E968F', 'fg')}
            multiline
            autoFocus={!!panel}
            maxLength={4000}
            style={{
              flex: 1,
              color: tc('#FFFFFF', 'fg'),
              fontSize: 15.5,
              paddingVertical: 9,
              maxHeight: answering ? 180 : 120,
            }}
          />
          {dictation.available && !dictation.listening ? (
            <Pressable
              onPress={() => void dictation.start()}
              accessibilityRole="button"
              accessibilityLabel="Answer by voice"
              hitSlop={6}
              style={{ width: 32, height: 36, alignItems: 'center', justifyContent: 'center' }}
            >
              <Glyph source={glyphs.podcast} size={20} color={tc('#FFFFFF', 'fg')} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => void send()}
          disabled={!ready}
          accessibilityRole="button"
          accessibilityLabel={answering ? 'Post answer' : 'Send'}
          style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}
        >
          {sending ? (
            <ActivityIndicator color={tc('#FFFFFF', 'fg')} />
          ) : (
            <Glyph
              source={ready ? glyphs.sendSolid : glyphs.send}
              size={36}
              color={ready ? tc('#FFFFFF', 'fg') : tc('#5E655F', 'fg')}
            />
          )}
        </Pressable>
      </View>

      {mode === 'thread' ? (
        <Pressable
          onPress={() => setAlsoInGroup((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: alsoInGroup }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}
        >
          <Ionicons
            name={alsoInGroup ? 'checkbox' : 'square-outline'}
            size={18}
            color={alsoInGroup ? tc(htg.yours, 'fg') : tc('#8E968F', 'fg')}
          />
          <Txt size={13} color={tc('#C9CEC8', 'fg')}>
            Also send to group
          </Txt>
        </Pressable>
      ) : null}

      {footer ? (
        <Pressable
          onPress={footer.onPress}
          hitSlop={6}
          accessibilityRole="button"
          style={{ alignSelf: 'center', paddingVertical: 2 }}
        >
          <Txt size={13} weight={600} color={tc(htg.yours, 'fg')}>
            {footer.label}
          </Txt>
        </Pressable>
      ) : null}

      {error || dictation.error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
          <Txt size={13} color={tc('#FF6B61', 'fg')} style={{ flex: 1 }}>
            {error ?? dictation.error}
          </Txt>
          {failed && error ? (
            <Txt
              size={13}
              weight={700}
              color={tc(htg.yours, 'fg')}
              accessibilityRole="button"
              onPress={() => void send()}
              suppressHighlighting
            >
              Retry
            </Txt>
          ) : null}
        </View>
      ) : null}
      <AttachDrawer
        visible={drawer}
        onClose={() => setDrawer(false)}
        room={MAX_ATTACHMENTS - files.length}
        onPick={(load) => void pick(load)}
        onGif={gif}
        onPoll={onCreatePoll}
        onVideoNote={videoNotes ? () => setRecorder(true) : undefined}
      />
      {videoNotes ? (
        <VideoNoteRecorder
          visible={recorder}
          onClose={() => setRecorder(false)}
          onSend={(note) => {
            setRecorder(false);
            void deliver('', [note], false);
          }}
          onError={(code) => {
            setRecorder(false);
            setError(attachmentError(code) ?? 'Couldn\u2019t record that. Try again.');
          }}
        />
      ) : null}
    </View>
  );
}

function AttachmentThumb({ item }: { item: Attachment }) {
  useTheme();
  if (item.kind === 'file') {
    return (
      <View
        style={{
          width: 150,
          height: 58,
          borderRadius: 10,
          backgroundColor: tc('#232825', 'bg'),
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 10,
        }}
      >
        <Glyph source={glyphs.file} size={22} color={tc('#FFFFFF', 'fg')} />
        <Txt size={12.5} color={tc('#FFFFFF', 'fg')} numberOfLines={2} style={{ flex: 1 }}>
          {item.name}
        </Txt>
      </View>
    );
  }
  const uri =
    item.kind === 'gif' ? item.previewUrl : item.kind === 'video' ? item.posterUri : item.uri;
  return (
    <View
      style={{
        width: 58,
        height: 58,
        borderRadius: 10,
        overflow: 'hidden',
        backgroundColor: tc('#232825', 'bg'),
      }}
    >
      {uri ? <Image source={{ uri }} autoplay style={{ width: 58, height: 58 }} /> : null}
      {item.kind !== 'image' ? (
        <View
          style={{
            position: 'absolute',
            left: 3,
            bottom: 3,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 2,
            paddingHorizontal: 3,
            borderRadius: 4,
            backgroundColor: tc('rgba(0,0,0,0.6)', 'bg'),
          }}
        >
          {item.kind === 'video' ? (
            <Ionicons name="videocam" size={10} color={tc('#FFFFFF', 'fg')} />
          ) : null}
          <Txt font="mono" size={9.5} weight={700} color={tc('#FFFFFF', 'fg')}>
            {item.kind === 'gif' ? 'GIF' : formatDuration(item.durationMs)}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}
