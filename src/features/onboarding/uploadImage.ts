import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { getSupabase } from '@/lib/supabase';

export type PublicBucket = 'avatars' | 'product-icons';

/** Square crop from the library, resized to 512px JPEG. Null when cancelled. */
export async function pickSquareImage(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  if (result.canceled || !result.assets[0]) return null;

  const resized = await ImageManipulator.manipulateAsync(result.assets[0].uri, [{ resize: { width: 512, height: 512 } }], {
    compress: 0.85,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return resized.uri;
}

/** Uploads to `{bucket}/{uid}/{random}.jpg` (the storage policy requires the uid folder). */
export async function uploadPublicImage(bucket: PublicBucket, userId: string, uri: string): Promise<string> {
  const db = getSupabase();
  if (!db) throw new Error('Not connected.');
  const body = await (await fetch(uri)).arrayBuffer();
  const path = `${userId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await db.storage.from(bucket).upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message);
  return path;
}
