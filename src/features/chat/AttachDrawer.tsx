import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import type * as MediaLibrary from 'expo-media-library';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';

import { Glyph, glyphs } from '@/components/brand/Glyph';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { config } from '@/lib/config';
import { htg, layout } from '@/theme/tokens';

import {
  fileAttachment,
  formatDuration,
  fromLibraryAsset,
  fromPickerAssets,
  type Attachment,
} from './attachments';
import { GifPicker } from './GifPicker';
import { camera, documentPicker, mediaLibrary } from './nativeMedia';
import { onYours, tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

/** Resolves picked items once the drawer has closed (native pickers can't open over a modal). */
export type PickLoader = () => Promise<Attachment[]>;

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Free slots left on this message. */
  room: number;
  onPick: (load: PickLoader) => void;
  onGif: (gif: Attachment) => void;
  /** Group chats only. */
  onPoll?: () => void;
  /** DMs only: round video message. */
  onVideoNote?: () => void;
};

type View_ = 'main' | 'document' | 'gif';
type Access = 'unknown' | 'ask' | 'denied' | 'limited' | 'all' | 'unavailable';

const COLUMNS = 3;
const GAP = 4;
const PAGE = 60;

async function openCamera(): Promise<Attachment[]> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) throw new Error('camera_denied');
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images', 'videos'],
    quality: 1,
  });
  return result.canceled ? [] : fromPickerAssets(result.assets);
}

async function openGallery(room: number, asFiles = false): Promise<Attachment[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: true,
    selectionLimit: room,
    quality: 1,
    preferredAssetRepresentationMode: asFiles
      ? ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current
      : ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Automatic,
  });
  return result.canceled ? [] : fromPickerAssets(result.assets.slice(0, room), asFiles);
}

async function openFiles(room: number): Promise<Attachment[]> {
  const picker = documentPicker();
  if (!picker) return [];
  const result = await picker.getDocumentAsync({
    multiple: room > 1,
    copyToCacheDirectory: true,
    type: '*/*',
  });
  if (result.canceled) return [];
  return result.assets
    .slice(0, room)
    .map((a) => fileAttachment({ uri: a.uri, name: a.name, size: a.size, mime: a.mimeType }));
}

/** [G4b] WhatsApp-style + drawer: Camera, Photos, Document, GIF, Poll, and a Recent grid. */
export function AttachDrawer({
  visible,
  onClose,
  room,
  onPick,
  onGif,
  onPoll,
  onVideoNote,
}: Props) {
  useTheme();
  const { width } = useWindowDimensions();
  const [view, setView] = useState<View_>('main');
  const [access, setAccess] = useState<Access>('unknown');
  const [recent, setRecent] = useState<MediaLibrary.Asset[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const pending = useRef<(() => void) | null>(null);
  const cursor = useRef<{ after?: string; done: boolean; loading: boolean }>({
    done: false,
    loading: false,
  });
  const cell = Math.floor((width - layout.gutter * 2 - GAP * (COLUMNS - 1)) / COLUMNS);

  const loadPage = useCallback(async (reset: boolean) => {
    const library = mediaLibrary();
    if (!library) return;
    const c = cursor.current;
    if (c.loading || (!reset && c.done)) return;
    c.loading = true;
    try {
      const page = await library.getAssetsAsync({
        first: PAGE,
        after: reset ? undefined : c.after,
        mediaType: ['photo', 'video'],
        sortBy: [['creationTime', false]],
      });
      c.after = page.endCursor;
      c.done = !page.hasNextPage;
      setRecent((prev) => (reset ? page.assets : [...prev, ...page.assets]));
    } finally {
      c.loading = false;
    }
  }, []);

  const loadRecent = useCallback(async () => {
    const library = mediaLibrary();
    if (!library) {
      setAccess('unavailable');
      return;
    }
    try {
      const perm = await library.getPermissionsAsync(false, ['photo', 'video']);
      if (!perm.granted) {
        setAccess(perm.canAskAgain ? 'ask' : 'denied');
        return;
      }
      setAccess(perm.accessPrivileges === 'limited' ? 'limited' : 'all');
      cursor.current = { done: false, loading: false };
      await loadPage(true);
    } catch {
      setAccess('unavailable');
    }
  }, [loadPage]);

  useEffect(() => {
    if (!visible) return;
    setView('main');
    setSelected([]);
    void loadRecent();
  }, [visible, loadRecent]);

  const askAccess = async () => {
    const library = mediaLibrary();
    if (!library) return;
    if (access === 'denied') {
      void Linking.openSettings();
      return;
    }
    await library.requestPermissionsAsync(false, ['photo', 'video']).catch(() => null);
    void loadRecent();
  };

  const manageLimited = async () => {
    await mediaLibrary()
      ?.presentPermissionsPickerAsync(['photo', 'video'])
      .catch(() => null);
    void loadRecent();
  };

  /** Close first, then run: the system pickers can't present over this sheet. */
  const afterClose = (fn: () => void) => {
    pending.current = fn;
    onClose();
  };
  const pick = (load: PickLoader) => afterClose(() => onPick(load));

  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= room ? prev : [...prev, id],
    );

  const addSelected = () => {
    const assets = selected
      .map((id) => recent.find((a) => a.id === id))
      .filter((a): a is MediaLibrary.Asset => !!a);
    pick(async () => {
      const out: Attachment[] = [];
      for (const a of assets) out.push(await fromLibraryAsset(a));
      return out;
    });
  };

  const full = room <= 0;
  const selectedVideos = selected.filter(
    (id) => recent.find((a) => a.id === id)?.mediaType === 'video',
  ).length;
  const addLabel =
    selectedVideos === 0
      ? `Add ${selected.length} photo${selected.length === 1 ? '' : 's'}`
      : selectedVideos === selected.length
        ? `Add ${selected.length} video${selected.length === 1 ? '' : 's'}`
        : `Add ${selected.length} items`;

  const tiles: {
    key: string;
    label: string;
    icon: React.ReactNode;
    onPress: () => void;
    disabled?: boolean;
  }[] = [
    {
      key: 'camera',
      label: 'Camera',
      icon: <Glyph source={glyphs.camera} size={26} color={tc('#FFFFFF', 'fg')} />,
      onPress: () => pick(openCamera),
      disabled: full,
    },
    {
      key: 'photos',
      label: 'Photos',
      icon: <Glyph source={glyphs.image} size={26} color={tc('#FFFFFF', 'fg')} />,
      onPress: () => pick(() => openGallery(room)),
      disabled: full,
    },
    {
      key: 'document',
      label: 'Document',
      icon: <Glyph source={glyphs.fileImport} size={26} color={tc('#FFFFFF', 'fg')} />,
      onPress: () => setView('document'),
      disabled: full,
    },
    ...(config.giphyKey
      ? [
          {
            key: 'gif',
            label: 'GIF',
            icon: (
              <View
                style={{
                  borderWidth: 2,
                  borderColor: tc('#FFFFFF', 'line'),
                  borderRadius: 5,
                  paddingHorizontal: 3,
                }}
              >
                <Txt font="mono" size={12} weight={700} color={tc('#FFFFFF', 'fg')}>
                  GIF
                </Txt>
              </View>
            ),
            onPress: () => setView('gif'),
          },
        ]
      : []),
    ...(onPoll
      ? [
          {
            key: 'poll',
            label: 'Poll',
            icon: <Glyph source={glyphs.poll} size={26} color={tc('#FFFFFF', 'fg')} />,
            onPress: () => afterClose(onPoll),
          },
        ]
      : []),
    ...(onVideoNote && camera()
      ? [
          {
            key: 'video-note',
            label: 'Video note',
            icon: <Glyph source={glyphs.videoCamera} size={26} color={tc('#FFFFFF', 'fg')} />,
            onPress: () => afterClose(onVideoNote),
          },
        ]
      : []),
  ];

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      scroll={false}
      onClosed={() => {
        const fn = pending.current;
        pending.current = null;
        fn?.();
      }}
    >
      {view === 'main' ? (
        <View style={{ gap: 18 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {tiles.map((t) => (
              <Pressable
                key={t.key}
                onPress={t.onPress}
                disabled={t.disabled}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                style={({ pressed }) => ({
                  flex: 1,
                  height: 84,
                  borderRadius: 16,
                  backgroundColor: pressed ? tc('#2C322E', 'bg') : tc('#232825', 'bg'),
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  opacity: t.disabled ? 0.4 : 1,
                })}
              >
                {t.icon}
                <Txt
                  size={tiles.length > 4 ? 12 : 14}
                  weight={600}
                  color={tc('#FFFFFF', 'fg')}
                  numberOfLines={1}
                >
                  {t.label}
                </Txt>
              </Pressable>
            ))}
          </View>

          {full ? (
            <Txt size={13} muted>
              That&rsquo;s the most you can add to one message.
            </Txt>
          ) : access === 'unavailable' ? (
            <Txt size={13} muted>
              Recent photos and videos show here after the next app update.
            </Txt>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Txt
                  font="mono"
                  size={11}
                  weight={700}
                  color={tc('#8E968F', 'fg')}
                  tracking={1}
                  style={{ flex: 1 }}
                >
                  RECENT
                </Txt>
                {access === 'limited' ? (
                  <Pressable
                    onPress={() => void manageLimited()}
                    hitSlop={8}
                    style={{ marginRight: 16 }}
                  >
                    <Txt size={13} weight={600} color={tc('#8E968F', 'fg')}>
                      Manage
                    </Txt>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => pick(() => openGallery(room))}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Txt size={13} weight={600} color={tc(htg.yours, 'fg')}>
                    All photos &rsaquo;
                  </Txt>
                </Pressable>
              </View>

              {access === 'ask' || access === 'denied' ? (
                <Pressable
                  onPress={() => void askAccess()}
                  accessibilityRole="button"
                  style={{
                    height: cell,
                    borderRadius: 14,
                    backgroundColor: tc('#171A18', 'bg'),
                    borderWidth: 1,
                    borderColor: tc('rgba(232,236,231,0.11)', 'line'),
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingHorizontal: 24,
                  }}
                >
                  <Txt size={14} weight={600} color={tc('#FFFFFF', 'fg')} center>
                    {access === 'denied' ? 'Photo access is off' : 'See your recent photos here'}
                  </Txt>
                  <Txt size={13} color={tc(htg.yours, 'fg')} weight={600} center>
                    {access === 'denied' ? 'Open Settings' : 'Allow access'}
                  </Txt>
                </Pressable>
              ) : access === 'unknown' ? (
                <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ height: cell }} />
              ) : recent.length === 0 ? (
                <Txt size={13} muted>
                  No photos yet.
                </Txt>
              ) : (
                <FlatList
                  data={recent}
                  keyExtractor={(a) => a.id}
                  numColumns={COLUMNS}
                  columnWrapperStyle={{ gap: GAP }}
                  contentContainerStyle={{ gap: GAP }}
                  style={{ height: cell * 2.4 + GAP * 2 }}
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                  onEndReached={() => void loadPage(false)}
                  onEndReachedThreshold={0.6}
                  extraData={selected}
                  renderItem={({ item: a }) => {
                    const index = selected.indexOf(a.id);
                    const on = index >= 0;
                    return (
                      <Pressable
                        key={a.id}
                        onPress={() => toggle(a.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={a.mediaType === 'video' ? 'Video' : 'Photo'}
                      >
                        <Image
                          source={{ uri: a.uri }}
                          contentFit="cover"
                          recyclingKey={a.id}
                          style={{
                            width: cell,
                            height: cell,
                            borderRadius: 8,
                            backgroundColor: tc('#232825', 'bg'),
                          }}
                        />
                        {a.mediaType === 'video' ? (
                          <View
                            style={{
                              position: 'absolute',
                              left: 6,
                              bottom: 5,
                              flexDirection: 'row',
                              gap: 3,
                              alignItems: 'center',
                            }}
                          >
                            <Ionicons name="videocam" size={12} color={tc('#FFFFFF', 'fg')} />
                            <Txt font="mono" size={10.5} weight={700} color={tc('#FFFFFF', 'fg')}>
                              {formatDuration(a.duration * 1000)}
                            </Txt>
                          </View>
                        ) : null}
                        <View
                          style={{
                            position: 'absolute',
                            top: 6,
                            right: 6,
                            width: 22,
                            height: 22,
                            borderRadius: 11,
                            borderWidth: 2,
                            borderColor: tc('#FFFFFF', 'line'),
                            backgroundColor: on
                              ? tc(htg.yours, 'bg')
                              : tc('rgba(0,0,0,0.25)', 'bg'),
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {on ? (
                            <Txt size={11} weight={700} color={onYours()}>
                              {index + 1}
                            </Txt>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  }}
                />
              )}

              {selected.length ? (
                <Pressable
                  onPress={addSelected}
                  accessibilityRole="button"
                  style={{
                    height: 50,
                    borderRadius: 25,
                    backgroundColor: tc(htg.yours, 'bg'),
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Txt size={16} weight={700} color={onYours()}>
                    {addLabel}
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          <Pressable
            onPress={() => setView('main')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
          >
            <Ionicons name="chevron-back" size={18} color={tc('#FFFFFF', 'fg')} />
            <Txt size={16} weight={700} color={tc('#FFFFFF', 'fg')}>
              {view === 'gif' ? 'GIF' : 'Document'}
            </Txt>
          </Pressable>
          {view === 'gif' ? (
            <GifPicker onPick={(gif) => afterClose(() => onGif(gif))} />
          ) : (
            <View
              style={{ borderRadius: 14, backgroundColor: tc('#232825', 'bg'), overflow: 'hidden' }}
            >
              {documentPicker() ? (
                <MenuRow
                  icon={<Glyph source={glyphs.file} size={22} color={tc('#FFFFFF', 'fg')} />}
                  label="Choose from files"
                  onPress={() => pick(() => openFiles(room))}
                />
              ) : null}
              <MenuRow
                icon={<Glyph source={glyphs.image} size={22} color={tc('#FFFFFF', 'fg')} />}
                label="Choose photo or video"
                onPress={() => pick(() => openGallery(room, true))}
                divider={!!documentPicker()}
              />
            </View>
          )}
        </View>
      )}
    </Sheet>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
  divider,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  divider?: boolean;
}) {
  useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        height: 54,
        borderTopWidth: divider ? 1 : 0,
        borderTopColor: tc('rgba(232,236,231,0.11)', 'line'),
        backgroundColor: pressed ? tc('#2C322E', 'bg') : 'transparent',
      })}
    >
      {icon}
      <Txt size={16} color={tc('#FFFFFF', 'fg')} style={{ flex: 1 }}>
        {label}
      </Txt>
      <Ionicons name="chevron-forward" size={16} color={tc('#8E968F', 'fg')} />
    </Pressable>
  );
}
