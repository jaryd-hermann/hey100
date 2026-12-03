import { Ionicons } from '@expo/vector-icons';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Txt } from '@/components/ui/Txt';
import { openLink } from '@/lib/openLink';

import { formatBytes, formatDuration, type Media } from './attachments';

const SINGLE = 230;
const TILE = 112;

/** Photos, GIFs and videos in a grid, documents as cards underneath. */
export function MediaGrid({ media, mine }: { media: Media[]; mine: boolean }) {
  const visual = media.filter((m) => m.kind !== 'file');
  const files = media.filter((m) => m.kind === 'file');
  const single = visual.length === 1;
  return (
    <View style={{ gap: 6 }}>
      {visual.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {visual.map((item, i) => {
            const width = single ? SINGLE : TILE;
            const height = single
              ? Math.round(SINGLE * Math.min(1.4, Math.max(0.5, (item.height ?? 1) / (item.width || 1))))
              : TILE;
            const key = item.path ?? item.url ?? String(i);
            return item.kind === 'video' ? (
              <VideoCard key={key} item={item} width={width} height={height} />
            ) : (
              <View key={key}>
                <Image
                  source={item.url ? { uri: single ? item.url : (item.previewUrl ?? item.url) } : undefined}
                  contentFit="cover"
                  autoplay
                  style={{ width, height, borderRadius: 12, backgroundColor: '#3C3C3B' }}
                  accessibilityLabel={item.kind === 'gif' ? 'GIF' : 'Photo'}
                />
                {item.kind === 'gif' ? <Badge label="GIF" /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {files.map((item, i) => (
        <FileCard key={item.path ?? String(i)} item={item} mine={mine} />
      ))}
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
function VideoCard({ item, width, height }: { item: Media; width: number; height: number }) {
  const [playing, setPlaying] = useState(false);
  if (playing && item.url) return <InlinePlayer url={item.url} width={width} height={height} />;
  return (
    <Pressable
      onPress={() => item.url && setPlaying(true)}
      accessibilityRole="button"
      accessibilityLabel={`Play video${item.durationMs ? `, ${formatDuration(item.durationMs)}` : ''}`}
      style={{ width, height, borderRadius: 12, overflow: 'hidden', backgroundColor: '#1F2320' }}
    >
      {item.posterUrl ? (
        <Image source={{ uri: item.posterUrl }} contentFit="cover" style={{ width, height }} />
      ) : null}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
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

function InlinePlayer({ url, width, height }: { url: string; width: number; height: number }) {
  const ref = useRef<VideoView>(null);
  const [ready, setReady] = useState(false);
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.play();
  });
  return (
    <View style={{ width, height, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' }}>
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
        <ActivityIndicator color="#FFFFFF" style={{ position: 'absolute', top: height / 2 - 10, left: width / 2 - 10 }} />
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

/** Opens in the in-app browser (PDFs, Office and iWork files preview there); share saves or forwards it. */
function FileCard({ item, mine }: { item: Media; mine: boolean }) {
  const [sharing, setSharing] = useState(false);
  const ink = mine ? '#111111' : '#FFFFFF';
  const sub = mine ? '#555555' : '#8E968F';
  const ext = (item.name?.split('.').pop() ?? '').toUpperCase().slice(0, 5);

  const share = async () => {
    if (!item.url || sharing) return;
    setSharing(true);
    try {
      const dir = new Directory(Paths.cache, 'attachments');
      dir.create({ idempotent: true });
      const safe = (item.name ?? 'file').replace(/[^\w.\- ]+/g, '_');
      const file = await File.downloadFileAsync(item.url, new File(dir, safe), { idempotent: true });
      await Sharing.shareAsync(file.uri, { mimeType: item.mime ?? undefined, dialogTitle: item.name ?? undefined });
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
        backgroundColor: mine ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)',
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
      <Pressable onPress={() => void share()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Share file">
        {sharing ? <ActivityIndicator color={ink} /> : <Ionicons name="share-outline" size={20} color={ink} />}
      </Pressable>
    </Pressable>
  );
}

/** Short text for a message that is only attachments (reply snapshots, previews). */
export function mediaLabel(kind: Media['kind'] | null | undefined): string {
  switch (kind) {
    case 'video':
      return 'Video';
    case 'gif':
      return 'GIF';
    case 'file':
      return 'Document';
    default:
      return 'Photo';
  }
}
