import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';

import { SearchField } from '@/components/ui/SearchField';
import { Txt } from '@/components/ui/Txt';
import { config } from '@/lib/config';

import type { Attachment } from './attachments';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

type GiphyImage = { url: string; width: string; height: string };
type GiphyGif = {
  id: string;
  title: string;
  images: { fixed_width: GiphyImage; downsized_medium?: GiphyImage; original: GiphyImage };
};

const LIMIT = 30;

async function fetchGifs(query: string, signal: AbortSignal): Promise<GiphyGif[]> {
  const q = query.trim();
  const base = 'https://api.giphy.com/v1/gifs';
  const params = `api_key=${config.giphyKey}&limit=${LIMIT}&rating=pg-13&bundle=messaging_non_clips`;
  const url = q
    ? `${base}/search?${params}&q=${encodeURIComponent(q)}`
    : `${base}/trending?${params}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`giphy_${res.status}`);
  return ((await res.json()) as { data: GiphyGif[] }).data ?? [];
}

export function toGifAttachment(g: GiphyGif): Attachment {
  const full = g.images.downsized_medium?.url ? g.images.downsized_medium : g.images.original;
  return {
    kind: 'gif',
    giphyId: g.id,
    url: full.url,
    previewUrl: g.images.fixed_width.url,
    width: Number(full.width) || 0,
    height: Number(full.height) || 0,
  };
}

/** GIPHY search + trending. Tapping a GIF picks it. */
export function GifPicker({ onPick }: { onPick: (gif: Attachment) => void }) {
  useTheme();
  const { width, height } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [gifs, setGifs] = useState<GiphyGif[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [keyboard, setKeyboard] = useState(0);
  const cell = Math.floor((width - 20 * 2 - 8) / 2);

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => setKeyboard(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboard(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    const t = setTimeout(
      () =>
        fetchGifs(query, ctl.signal)
          .then((data) => {
            setGifs(data);
            setFailed(false);
          })
          .catch(() => !ctl.signal.aborted && setFailed(true))
          .finally(() => !ctl.signal.aborted && setLoading(false)),
      query ? 300 : 0,
    );
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [query]);

  return (
    <View
      style={{ gap: 10, height: keyboard ? Math.max(220, height - keyboard - 150) : height * 0.62 }}
    >
      <SearchField value={query} onChangeText={setQuery} placeholder="Search GIPHY" />
      {loading && !gifs.length ? (
        <ActivityIndicator color={tc('#8E968F', 'fg')} style={{ marginTop: 30 }} />
      ) : failed && !gifs.length ? (
        <Txt size={14} muted center style={{ marginTop: 30 }}>
          Couldn&rsquo;t load GIFs. Check your connection.
        </Txt>
      ) : (
        <FlatList
          data={gifs}
          keyExtractor={(g) => g.id}
          numColumns={2}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          columnWrapperStyle={{ gap: 8 }}
          contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
          ListEmptyComponent={
            <Txt size={14} muted center style={{ marginTop: 30 }}>
              No GIFs for &ldquo;{query}&rdquo;.
            </Txt>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onPick(toGifAttachment(item))}
              accessibilityRole="button"
              accessibilityLabel={item.title || 'GIF'}
            >
              <Image
                source={{ uri: item.images.fixed_width.url }}
                autoplay
                contentFit="cover"
                style={{
                  width: cell,
                  height: Math.round(cell * 0.75),
                  borderRadius: 10,
                  backgroundColor: tc('#232825', 'bg'),
                }}
              />
            </Pressable>
          )}
        />
      )}
      <Txt font="mono" size={10.5} weight={700} color={tc('#8E968F', 'fg')} center tracking={1}>
        POWERED BY GIPHY
      </Txt>
    </View>
  );
}
