import { Ionicons } from '@expo/vector-icons';
import { useEventListener } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { PoolDmCard } from '@/features/peekPool/PoolDmCard';
import { openLink } from '@/lib/openLink';
import { useTheme } from '@/theme/ThemeProvider';
import { htg } from '@/theme/tokens';

import { formatBytes, formatDuration, type Media } from './attachments';
import { mediaLibrary } from './nativeMedia';

const SINGLE = 230;
const TILE = 112;
export const VIDEO_NOTE_SIZE = 240;

/** Photos, GIFs and videos in a grid, documents as cards underneath. Tapping a photo opens the album viewer. */
export function MediaGrid({
  media,
  mine,
  sender,
  sentAt,
  onLongPress,
}: {
  media: Media[];
  mine: boolean;
  /** Viewer title. */
  sender?: string | null;
  sentAt?: string | null;
  /** The message menu; tappable media would otherwise swallow the bubble's long press. */
  onLongPress?: () => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const notes = media.filter((m) => m.kind === 'video_note');
  const visual = media.filter((m) => m.kind === 'image' || m.kind === 'gif' || m.kind === 'video');
  const files = media.filter((m) => m.kind === 'file');
  const cards = media.filter((m) => m.kind === 'card');
  const single = visual.length === 1;
  return (
    <View style={{ gap: 6 }}>
      {notes.map((item, i) => (
        <VideoNote key={item.path ?? String(i)} item={item} onLongPress={onLongPress} />
      ))}
      {visual.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {visual.map((item, i) => {
            const width = single ? SINGLE : TILE;
            const height = single
              ? Math.round(
                  SINGLE * Math.min(1.4, Math.max(0.5, (item.height ?? 1) / (item.width || 1))),
                )
              : TILE;
            const key = item.path ?? item.url ?? String(i);
            return item.kind === 'video' ? (
              <VideoCard
                key={key}
                item={item}
                width={width}
                height={height}
                onLongPress={onLongPress}
              />
            ) : (
              <Pressable
                key={key}
                onPress={() => item.url && setOpen(i)}
                onLongPress={onLongPress}
                delayLongPress={280}
                accessibilityRole="imagebutton"
                accessibilityLabel={item.kind === 'gif' ? 'GIF, open' : 'Photo, open'}
              >
                <Image
                  source={
                    item.url
                      ? { uri: single ? item.url : (item.previewUrl ?? item.url) }
                      : undefined
                  }
                  contentFit="cover"
                  autoplay
                  style={{ width, height, borderRadius: 12, backgroundColor: '#3C3C3B' }}
                />
                {item.kind === 'gif' ? <Badge label="GIF" /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {files.map((item, i) => (
        <FileCard key={item.path ?? String(i)} item={item} mine={mine} />
      ))}
      {cards.map((item, i) => (
        <LinkCard key={item.url ?? String(i)} item={item} />
      ))}
      {open !== null ? (
        <MediaViewer
          items={visual}
          start={open}
          title={sender || 'Media'}
          sentAt={sentAt}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

function Badge({ label }: { label: string }) {
  return (
    <View
      style={{
        position: 'absolute',
        left: 6,
        bottom: 6,
        paddingHorizontal: 6,
        height: 18,
        borderRadius: 5,
        backgroundColor: 'rgba(0,0,0,0.6)',
        justifyContent: 'center',
      }}
    >
      <Txt font="mono" size={10.5} weight={700} color="#FFFFFF">
        {label}
      </Txt>
    </View>
  );
}

/** Poster until tapped, then an inline player with sound, native controls and full screen. */
function VideoCard({
  item,
  width,
  height,
  radius = 12,
  onLongPress,
}: {
  item: Media;
  width: number;
  height: number;
  radius?: number;
  onLongPress?: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  if (playing && item.url)
    return <InlinePlayer url={item.url} width={width} height={height} radius={radius} />;
  return (
    <Pressable
      onPress={() => item.url && setPlaying(true)}
      onLongPress={onLongPress}
      delayLongPress={280}
      accessibilityRole="button"
      accessibilityLabel={`Play video${item.durationMs ? `, ${formatDuration(item.durationMs)}` : ''}`}
      style={{
        width,
        height,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: '#1F2320',
      }}
    >
      {item.posterUrl ? (
        <Image source={{ uri: item.posterUrl }} contentFit="cover" style={{ width, height }} />
      ) : null}
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: 'rgba(0,0,0,0.55)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="play" size={24} color="#FFFFFF" style={{ marginLeft: 3 }} />
        </View>
      </View>
      {item.durationMs ? <Badge label={formatDuration(item.durationMs)} /> : null}
    </Pressable>
  );
}

function InlinePlayer({
  url,
  width,
  height,
  radius,
}: {
  url: string;
  width: number;
  height: number;
  radius: number;
}) {
  const ref = useRef<VideoView>(null);
  const [ready, setReady] = useState(false);
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.play();
  });
  return (
    <View
      style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: '#000' }}
    >
      <VideoView
        ref={ref}
        player={player}
        nativeControls
        fullscreenOptions={{ enable: true }}
        allowsPictureInPicture
        contentFit="contain"
        onFirstFrameRender={() => setReady(true)}
        style={{ width, height }}
      />
      {!ready ? (
        <ActivityIndicator
          color="#FFFFFF"
          style={{ position: 'absolute', top: height / 2 - 10, left: width / 2 - 10 }}
        />
      ) : null}
      <Pressable
        onPress={() => void ref.current?.enterFullscreen()}
        accessibilityRole="button"
        accessibilityLabel="Full screen"
        hitSlop={8}
        style={{
          position: 'absolute',
          top: 8,
          right: 8,
          width: 30,
          height: 30,
          borderRadius: 15,
          backgroundColor: 'rgba(0,0,0,0.55)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="expand" size={16} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

/** Round DM video message: muted loop until tapped, then once from the start with sound. */
export function VideoNote({
  item,
  size = VIDEO_NOTE_SIZE,
  onLongPress,
}: {
  item: Media;
  size?: number;
  onLongPress?: () => void;
}) {
  const [sound, setSound] = useState(false);
  const soundRef = useRef(false);
  const player = useVideoPlayer(item.url ?? null, (p) => {
    p.muted = true;
    p.loop = true;
    p.play();
  });

  const loopMuted = () => {
    soundRef.current = false;
    setSound(false);
    player.muted = true;
    player.loop = true;
    player.currentTime = 0;
    player.play();
  };

  useEventListener(player, 'playToEnd', () => {
    if (soundRef.current) loopMuted();
  });

  const toggle = () => {
    if (!item.url) return;
    if (soundRef.current) {
      loopMuted();
      return;
    }
    soundRef.current = true;
    setSound(true);
    player.loop = false;
    player.muted = false;
    player.currentTime = 0;
    player.play();
  };

  return (
    <Pressable
      onPress={toggle}
      onLongPress={onLongPress}
      delayLongPress={280}
      accessibilityRole="button"
      accessibilityLabel={
        sound
          ? 'Mute video message'
          : `Play video message with sound${item.durationMs ? `, ${formatDuration(item.durationMs)}` : ''}`
      }
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 3,
        borderColor: htg.verified,
        padding: 3,
      }}
    >
      <View
        style={{ flex: 1, borderRadius: size / 2, overflow: 'hidden', backgroundColor: '#1F2320' }}
      >
        {item.posterUrl ? (
          <Image
            source={{ uri: item.posterUrl }}
            contentFit="cover"
            style={{ position: 'absolute', width: '100%', height: '100%' }}
          />
        ) : null}
        {item.url ? (
          <VideoView
            player={player}
            nativeControls={false}
            contentFit="cover"
            style={{ flex: 1 }}
            pointerEvents="none"
          />
        ) : null}
      </View>
      <View
        style={{
          position: 'absolute',
          bottom: 14,
          alignSelf: 'center',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: 8,
          height: 22,
          borderRadius: 11,
          backgroundColor: 'rgba(0,0,0,0.55)',
        }}
      >
        <Ionicons name={sound ? 'volume-high' : 'volume-mute'} size={12} color="#FFFFFF" />
        {item.durationMs ? (
          <Txt font="mono" size={11} weight={700} color="#FFFFFF">
            {formatDuration(item.durationMs)}
          </Txt>
        ) : null}
      </View>
    </Pressable>
  );
}

/* ---------------------------------------------------------------- */
/* Album viewer                                                     */
/* ---------------------------------------------------------------- */

const VIEWER_GAP = 10;

function clock(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function heightFor(item: Media, width: number): number {
  const fallback = item.kind === 'video' ? 16 / 9 : 1;
  const ratio = item.width && item.height ? item.height / item.width : fallback;
  return Math.round(width * Math.min(2.2, Math.max(0.3, ratio)));
}

/** A local copy with a real extension, for the share sheet and Photos. */
async function download(item: Media): Promise<{ uri: string }> {
  const dir = new Directory(Paths.cache, 'attachments');
  dir.create({ idempotent: true });
  const fromPath = item.path?.split('/').pop();
  const name =
    fromPath ||
    `${item.kind === 'gif' ? 'gif' : 'media'}-${Date.now()}.${item.kind === 'gif' ? 'gif' : 'jpg'}`;
  return File.downloadFileAsync(item.url ?? '', new File(dir, name), { idempotent: true });
}

/** WhatsApp-style album: every photo and video in the message stacked full width, opened at the one tapped. */
export function MediaViewer({
  items,
  start,
  title,
  sentAt,
  onClose,
}: {
  items: Media[];
  start: number;
  title: string;
  sentAt?: string | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const scrolled = useRef(false);
  const [current, setCurrent] = useState(start);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const heights = useMemo(() => items.map((m) => heightFor(m, width)), [items, width]);
  const offsets = useMemo(() => {
    let y = 0;
    return heights.map((h) => {
      const at = y;
      y += h + VIEWER_GAP;
      return at;
    });
  }, [heights]);
  const time = clock(sentAt);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 2000);
  };

  const share = async () => {
    const item = items[current];
    if (!item?.url || busy) return;
    setMenu(false);
    setBusy(true);
    try {
      const file = await download(item);
      await Sharing.shareAsync(file.uri, { mimeType: item.mime ?? undefined });
    } catch (e) {
      console.warn('[viewer] share', e);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const item = items[current];
    if (!item?.url || busy) return;
    setMenu(false);
    setBusy(true);
    let file: { uri: string } | null = null;
    try {
      file = await download(item);
      const library = mediaLibrary();
      if (!library) throw new Error('media_library_unavailable');
      // Read-write, not add-only: asking for add-only on a binary without its usage string would crash.
      let perm = await library.getPermissionsAsync(false);
      if (!perm.granted && perm.canAskAgain) perm = await library.requestPermissionsAsync(false);
      if (!perm.granted) throw new Error('photos_denied');
      await library.saveToLibraryAsync(file.uri);
      flash('Saved to Photos');
    } catch (e) {
      // Builds without the "add to Photos" permission: the share sheet has Save Image / Save Video.
      console.warn('[viewer] save', e);
      if (file)
        await Sharing.shareAsync(file.uri, { mimeType: item.mime ?? undefined }).catch(
          () => undefined,
        );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: '#000000' }}>
        <View
          style={{
            paddingTop: insets.top + 4,
            paddingBottom: 10,
            paddingHorizontal: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={{ padding: 6 }}
          >
            <Ionicons name="chevron-back" size={26} color="#FFFFFF" />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Txt size={16} weight={700} color="#FFFFFF" numberOfLines={1}>
              {title}
            </Txt>
            <Txt size={12.5} color="#8E968F">
              {notice ?? `${items.length} ${items.length === 1 ? 'Item' : 'Items'}`}
            </Txt>
          </View>
          <Pressable
            onPress={() => setMenu((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="More"
            style={{ padding: 6, width: 38, alignItems: 'center' }}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons name="ellipsis-horizontal" size={22} color="#FFFFFF" />
            )}
          </Pressable>
        </View>

        <ScrollView
          ref={scroll}
          contentOffset={{ x: 0, y: offsets[start] ?? 0 }}
          onLayout={() => {
            if (scrolled.current) return;
            scrolled.current = true;
            scroll.current?.scrollTo({ y: offsets[start] ?? 0, animated: false });
          }}
          scrollEventThrottle={64}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y + 80;
            let i = 0;
            while (i + 1 < offsets.length && offsets[i + 1] <= y) i++;
            if (i !== current) setCurrent(i);
          }}
          contentContainerStyle={{ gap: VIEWER_GAP, paddingBottom: insets.bottom + 24 }}
        >
          {items.map((item, i) => (
            <View key={item.path ?? item.url ?? String(i)}>
              {item.kind === 'video' ? (
                <VideoCard item={item} width={width} height={heights[i]} radius={0} />
              ) : (
                <Image
                  source={item.url ? { uri: item.url } : undefined}
                  contentFit="contain"
                  autoplay
                  style={{ width, height: heights[i], backgroundColor: '#111111' }}
                  accessibilityLabel={item.kind === 'gif' ? 'GIF' : 'Photo'}
                />
              )}
              {time ? (
                <Txt
                  size={12}
                  weight={600}
                  color="#FFFFFF"
                  style={{
                    position: 'absolute',
                    right: 10,
                    bottom: 8,
                    textShadowColor: 'rgba(0,0,0,0.7)',
                    textShadowRadius: 4,
                  }}
                >
                  {time}
                </Txt>
              ) : null}
            </View>
          ))}
        </ScrollView>

        {menu ? (
          <Pressable
            onPress={() => setMenu(false)}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          >
            <View
              style={{
                position: 'absolute',
                top: insets.top + 50,
                right: 10,
                width: 200,
                borderRadius: 14,
                backgroundColor: '#232825',
                overflow: 'hidden',
              }}
            >
              <ViewerMenuRow icon="share-outline" label="Share" onPress={() => void share()} />
              <ViewerMenuRow
                icon="download-outline"
                label="Save"
                onPress={() => void save()}
                divider
              />
            </View>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

function ViewerMenuRow({
  icon,
  label,
  onPress,
  divider,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  divider?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        height: 48,
        borderTopWidth: divider ? 1 : 0,
        borderTopColor: 'rgba(232,236,231,0.11)',
        backgroundColor: pressed ? '#2C322E' : 'transparent',
      })}
    >
      <Txt size={16} color="#FFFFFF">
        {label}
      </Txt>
      <Ionicons name={icon} size={19} color="#FFFFFF" />
    </Pressable>
  );
}

/** Opens in the in-app browser (PDFs, Office and iWork files preview there); share saves or forwards it. */
function FileCard({ item, mine }: { item: Media; mine: boolean }) {
  const { isDark } = useTheme();
  const [sharing, setSharing] = useState(false);
  const lightMine = mine && !isDark;
  const ink = lightMine ? '#FFFFFF' : mine ? '#111111' : isDark ? '#FFFFFF' : '#0E100F';
  const sub = lightMine ? 'rgba(255,255,255,0.78)' : mine ? '#555555' : '#8E968F';
  const ext = (item.name?.split('.').pop() ?? '').toUpperCase().slice(0, 5);

  const share = async () => {
    if (!item.url || sharing) return;
    setSharing(true);
    try {
      const dir = new Directory(Paths.cache, 'attachments');
      dir.create({ idempotent: true });
      const safe = (item.name ?? 'file').replace(/[^\w.\- ]+/g, '_');
      const file = await File.downloadFileAsync(item.url, new File(dir, safe), {
        idempotent: true,
      });
      await Sharing.shareAsync(file.uri, {
        mimeType: item.mime ?? undefined,
        dialogTitle: item.name ?? undefined,
      });
    } catch {
      // Dismissed or offline; nothing to clean up.
    } finally {
      setSharing(false);
    }
  };

  return (
    <Pressable
      onPress={() => item.url && void openLink(item.url)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${item.name ?? 'file'}`}
      style={{
        width: SINGLE,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 10,
        borderRadius: 12,
        backgroundColor: lightMine
          ? 'rgba(255,255,255,0.14)'
          : mine
            ? 'rgba(0,0,0,0.06)'
            : isDark
              ? 'rgba(255,255,255,0.06)'
              : 'rgba(0,0,0,0.06)',
      }}
    >
      <Glyph source={glyphs.file} size={28} color={ink} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={14} weight={600} color={ink} numberOfLines={2}>
          {item.name ?? 'File'}
        </Txt>
        <Txt font="mono" size={11} color={sub}>
          {[ext, formatBytes(item.size)].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      <Pressable
        onPress={() => void share()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Share file"
      >
        {sharing ? (
          <ActivityIndicator color={ink} />
        ) : (
          <Ionicons name="share-outline" size={20} color={ink} />
        )}
      </Pressable>
    </Pressable>
  );
}

/** In-app link card sent by htg.chat; only app paths open. */
function LinkCard({ item }: { item: Media }) {
  const router = useRouter();
  const url = item.url ?? '';
  if (!url.startsWith('/')) return null;
  if (url.startsWith('/earn?tab=pool')) return <PoolDmCard url={url} />;
  return (
    <Pressable
      onPress={() => router.push(url as Href)}
      accessibilityRole="link"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        minWidth: 220,
        padding: 12,
        borderRadius: 14,
        backgroundColor: '#171A18',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Txt size={14} weight={700}>
        {item.name ?? 'Open'}
      </Txt>
      <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
    </Pressable>
  );
}

/** Short text for a message that is only attachments (reply snapshots, previews). */
export function mediaLabel(kind: Media['kind'] | null | undefined): string {
  switch (kind) {
    case 'video':
      return 'Video';
    case 'video_note':
      return 'Video message';
    case 'gif':
      return 'GIF';
    case 'file':
      return 'Document';
    case 'card':
      return 'Link';
    default:
      return 'Photo';
  }
}
