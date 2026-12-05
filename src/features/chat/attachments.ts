import { encode as encodeBase64 } from 'base64-arraybuffer';
import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import type * as ImagePicker from 'expo-image-picker';
import type * as MediaLibrary from 'expo-media-library';

import { config } from '@/lib/config';
import { getSupabase, type Db } from '@/lib/supabase';

import { mediaLibrary, videoThumbnails } from './nativeMedia';

/** Up to 4 per message (enforced again in Postgres). */
export const MAX_ATTACHMENTS = 4;
/** Bucket limit. The project's global Storage limit can be lower; uploads over it fail with 413. */
export const MAX_FILE_BYTES = 1024 * 1024 * 1024;

export type Attachment =
  | { kind: 'image'; uri: string; width: number; height: number }
  | {
      kind: 'video';
      uri: string;
      width: number;
      height: number;
      durationMs: number | null;
      posterUri: string | null;
      size: number;
      mime: string;
      /** A round DM video message (`video_note`). */
      note?: boolean;
    }
  | { kind: 'file'; uri: string; name: string; size: number; mime: string }
  | {
      kind: 'gif';
      giphyId: string;
      url: string;
      previewUrl: string;
      width: number;
      height: number;
    };

/** One attachment as the app renders it. URLs are short-lived signed URLs (GIFs: GIPHY's). */
export type Media = {
  /** `card`: an in-app link card from htg.chat (url is an app path). */
  kind: 'image' | 'video' | 'video_note' | 'gif' | 'file' | 'card';
  path: string | null;
  url: string | null;
  posterUrl: string | null;
  previewUrl: string | null;
  width: number | null;
  height: number | null;
  name: string | null;
  size: number | null;
  mime: string | null;
  durationMs: number | null;
};

export type UploadControl = {
  signal?: AbortSignal;
  /** 0–1 across every file in the message. */
  onProgress?: (fraction: number) => void;
};

export class UploadCancelled extends Error {
  constructor() {
    super('upload_cancelled');
  }
}

/* ---------------------------------------------------------------- */
/* Turning picked assets into attachments                           */
/* ---------------------------------------------------------------- */

const VIDEO_MIME: Record<string, string> = {
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  webm: 'video/webm',
};

const ALLOWED_FILE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/gif',
  'video/mp4',
  'video/quicktime',
  'video/x-m4v',
  'video/webm',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/rtf',
  'application/zip',
  'application/octet-stream',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.apple.keynote',
  'application/vnd.apple.pages',
  'application/vnd.apple.numbers',
]);

const extOf = (name: string | null | undefined) =>
  (name?.split('?')[0].split('.').pop() ?? '').toLowerCase();
const stripFragment = (uri: string) => uri.split('#')[0];

function fileSize(uri: string): number {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

export async function imageAttachment(
  uri: string,
  width: number,
  height: number,
): Promise<Attachment> {
  const wide = width >= height;
  const resized = await ImageManipulator.manipulateAsync(
    uri,
    [
      {
        resize: wide
          ? { width: Math.min(1600, width || 1600) }
          : { height: Math.min(1600, height || 1600) },
      },
    ],
    { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { kind: 'image', uri: resized.uri, width: resized.width, height: resized.height };
}

async function posterFor(uri: string): Promise<string | null> {
  const thumbs = videoThumbnails();
  if (!thumbs) return null;
  try {
    const thumb = await thumbs.getThumbnailAsync(uri, { time: 0, quality: 0.7 });
    const wide = thumb.width >= thumb.height;
    const small = await ImageManipulator.manipulateAsync(
      thumb.uri,
      [{ resize: wide ? { width: 720 } : { height: 720 } }],
      { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG },
    );
    return small.uri;
  } catch {
    return null;
  }
}

export async function videoAttachment(input: {
  uri: string;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  size?: number | null;
  mime?: string | null;
  name?: string | null;
}): Promise<Attachment> {
  const uri = stripFragment(input.uri);
  const size = input.size || fileSize(uri);
  if (size > MAX_FILE_BYTES) throw new Error('file_too_large');
  return {
    kind: 'video',
    uri,
    width: input.width ?? 0,
    height: input.height ?? 0,
    durationMs: input.durationMs ?? null,
    posterUri: await posterFor(uri),
    size,
    mime:
      input.mime && ALLOWED_FILE_MIME.has(input.mime) && input.mime.startsWith('video/')
        ? input.mime
        : (VIDEO_MIME[extOf(input.name ?? uri)] ?? 'video/mp4'),
  };
}

export function fileAttachment(input: {
  uri: string;
  name?: string | null;
  size?: number | null;
  mime?: string | null;
}): Attachment {
  const uri = stripFragment(input.uri);
  const size = input.size || fileSize(uri);
  if (size > MAX_FILE_BYTES) throw new Error('file_too_large');
  const mime =
    input.mime && ALLOWED_FILE_MIME.has(input.mime) ? input.mime : 'application/octet-stream';
  const name = (input.name || uri.split('/').pop() || 'File').slice(0, 200);
  return { kind: 'file', uri, name, size, mime };
}

/** Image picker / camera result → attachments. `asFiles` keeps originals as documents. */
export async function fromPickerAssets(
  assets: ImagePicker.ImagePickerAsset[],
  asFiles = false,
): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const a of assets) {
    if (asFiles) {
      out.push(
        fileAttachment({ uri: a.uri, name: a.fileName, size: a.fileSize, mime: a.mimeType }),
      );
    } else if (a.type === 'video') {
      out.push(
        await videoAttachment({
          uri: a.uri,
          width: a.width,
          height: a.height,
          durationMs: a.duration ?? null,
          size: a.fileSize,
          mime: a.mimeType,
          name: a.fileName,
        }),
      );
    } else {
      out.push(await imageAttachment(a.uri, a.width, a.height));
    }
  }
  return out;
}

/** A camera-roll asset from the drawer's Recent grid. */
export async function fromLibraryAsset(asset: MediaLibrary.Asset): Promise<Attachment> {
  const library = mediaLibrary();
  if (!library) throw new Error('media_library_unavailable');
  const info = await library.getAssetInfoAsync(asset, { shouldDownloadFromNetwork: true });
  const uri = info.localUri ?? asset.uri;
  if (asset.mediaType === 'video') {
    return videoAttachment({
      uri,
      width: asset.width,
      height: asset.height,
      durationMs: Math.round((asset.duration ?? 0) * 1000),
      name: asset.filename,
    });
  }
  return imageAttachment(uri, asset.width, asset.height);
}

/* ---------------------------------------------------------------- */
/* Uploading                                                        */
/* ---------------------------------------------------------------- */

type MediaPayload = {
  kind: Attachment['kind'] | 'video_note';
  path?: string;
  poster_path?: string | null;
  mime?: string;
  width?: number;
  height?: number;
  name?: string;
  size_bytes?: number;
  duration_ms?: number | null;
  giphy_id?: string;
  url?: string;
  preview_url?: string;
};

// iOS reports durations (and some sizes) as fractional numbers; the columns are integers.
const int = (n: number) => Math.max(0, Math.round(n || 0));

// Supabase's resumable endpoint requires exactly 6 MB chunks.
const CHUNK = 6 * 1024 * 1024;
const RETRIES = 3;

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

const b64 = (s: string) => encodeBase64(Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer);
const randomName = (ext: string) =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${ext || 'bin'}`;

/** Storage answers size and type refusals in several shapes (413/415, or 400 with a message). */
function uploadError(status: number, body: string | null | undefined): Error {
  const text = body ?? '';
  if (status === 413 || /maximum (allowed )?size|too large|EntityTooLarge|exceeded/i.test(text)) {
    return new Error('file_too_large');
  }
  if (status === 415 || /mime ?type|InvalidMimeType|not supported/i.test(text)) {
    return new Error('unsupported_type');
  }
  return new Error(`upload_failed_${status}${text ? `: ${text.slice(0, 200)}` : ''}`);
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (init.signal?.aborted) throw new UploadCancelled();
    throw new Error(`network: ${(e as Error)?.message ?? ''}`);
  }
}

async function authHeaders() {
  const { data } = await need().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('not_signed_in');
  return {
    authorization: `Bearer ${token}`,
    apikey: config.supabaseAnonKey ?? '',
    'tus-resumable': '1.0.0',
  };
}

function patchChunk(
  url: string,
  headers: Record<string, string>,
  offset: number,
  bytes: Uint8Array,
  signal: AbortSignal | undefined,
  onSent: (sent: number) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    signal?.addEventListener('abort', abort);
    const done = () => signal?.removeEventListener('abort', abort);
    xhr.open('PATCH', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.setRequestHeader('upload-offset', String(offset));
    xhr.setRequestHeader('content-type', 'application/offset+octet-stream');
    xhr.upload.onprogress = (e) => onSent(e.loaded);
    xhr.onload = () => {
      done();
      if (xhr.status === 204)
        resolve(Number(xhr.getResponseHeader('upload-offset') ?? offset + bytes.length));
      else reject(uploadError(xhr.status, xhr.responseText));
    };
    xhr.onerror = () => {
      done();
      reject(new Error('network'));
    };
    xhr.onabort = () => {
      done();
      reject(new UploadCancelled());
    };
    xhr.send(bytes);
  });
}

/** TUS resumable upload, read from disk 6 MB at a time so 1 GB never sits in memory. */
async function resumableUpload(
  bucket: string,
  path: string,
  uri: string,
  mime: string,
  signal: AbortSignal | undefined,
  onBytes: (uploaded: number) => void,
) {
  const file = new File(uri);
  const size = file.size ?? 0;
  const headers = await authHeaders();
  const meta = `bucketName ${b64(bucket)},objectName ${b64(path)},contentType ${b64(mime)},cacheControl ${b64('3600')}`;
  const created = await request(`${config.supabaseUrl}/storage/v1/upload/resumable`, {
    method: 'POST',
    headers: {
      ...headers,
      'upload-length': String(size),
      'upload-metadata': meta,
      'x-upsert': 'false',
    },
    signal,
  });
  if (created.status !== 201)
    throw uploadError(created.status, await created.text().catch(() => ''));
  const location = created.headers.get('location');
  if (!location) throw new Error('upload_failed');

  const handle = file.open();
  let offset = 0;
  try {
    while (offset < size) {
      if (signal?.aborted) throw new UploadCancelled();
      handle.offset = offset;
      const bytes = handle.readBytes(Math.min(CHUNK, size - offset));
      for (let attempt = 0; ; attempt++) {
        try {
          const start = offset;
          offset = await patchChunk(location, headers, start, bytes, signal, (sent) =>
            onBytes(start + sent),
          );
          break;
        } catch (e) {
          if (
            e instanceof UploadCancelled ||
            attempt >= RETRIES ||
            ['file_too_large', 'unsupported_type'].includes((e as Error).message)
          )
            throw e;
          // Ask the server where it got to, then resend from there.
          const head = await request(location, { method: 'HEAD', headers });
          const at = Number(head.headers.get('upload-offset'));
          if (Number.isFinite(at) && at !== offset) {
            offset = at;
            break;
          }
        }
      }
      onBytes(offset);
    }
  } catch (e) {
    void fetch(location, { method: 'DELETE', headers }).catch(() => undefined);
    throw e;
  } finally {
    handle.close();
  }
}

async function smallUpload(bucket: string, path: string, uri: string, mime: string) {
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await need().storage.from(bucket).upload(path, body, { contentType: mime });
  if (!error) return;
  const status = Number(
    (error as { status?: number; statusCode?: string }).status ??
      (error as { statusCode?: string }).statusCode ??
      0,
  );
  if (!status && /network|fetch/i.test(error.message)) throw new Error(`network: ${error.message}`);
  throw uploadError(status, error.message);
}

/** Uploads into `{prefix}/…` and returns the media payload for post_* / send_dm. */
export async function uploadAttachments(
  bucket: 'message-media' | 'dm-media',
  prefix: string,
  files: Attachment[],
  ctl: UploadControl = {},
): Promise<MediaPayload[]> {
  const weight = (f: Attachment) =>
    f.kind === 'video' || f.kind === 'file' ? f.size : f.kind === 'image' ? 300_000 : 0;
  const total = Math.max(
    1,
    files.reduce((n, f) => n + weight(f), 0),
  );
  let done = 0;
  const report = (current: number) => ctl.onProgress?.(Math.min(1, (done + current) / total));
  const uploaded: string[] = [];
  const out: MediaPayload[] = [];

  try {
    for (const f of files) {
      if (ctl.signal?.aborted) throw new UploadCancelled();
      if (f.kind === 'gif') {
        out.push({
          kind: 'gif',
          giphy_id: f.giphyId,
          url: f.url,
          preview_url: f.previewUrl,
          width: int(f.width),
          height: int(f.height),
        });
        continue;
      }
      if (f.kind === 'image') {
        const path = `${prefix}/${randomName('jpg')}`;
        await smallUpload(bucket, path, f.uri, 'image/jpeg');
        uploaded.push(path);
        out.push({
          kind: 'image',
          path,
          mime: 'image/jpeg',
          width: int(f.width),
          height: int(f.height),
        });
      } else if (f.kind === 'video') {
        let posterPath: string | null = null;
        if (f.posterUri) {
          posterPath = `${prefix}/${randomName('jpg')}`;
          await smallUpload(bucket, posterPath, f.posterUri, 'image/jpeg');
          uploaded.push(posterPath);
        }
        const path = `${prefix}/${randomName(f.mime === 'video/quicktime' ? 'mov' : extOf(f.uri) || 'mp4')}`;
        await resumableUpload(bucket, path, f.uri, f.mime, ctl.signal, report);
        uploaded.push(path);
        out.push({
          kind: f.note ? 'video_note' : 'video',
          path,
          poster_path: posterPath,
          mime: f.mime,
          width: int(f.width),
          height: int(f.height),
          size_bytes: int(f.size),
          duration_ms: f.durationMs == null ? null : int(f.durationMs),
        });
      } else {
        const path = `${prefix}/${randomName(extOf(f.name))}`;
        await resumableUpload(bucket, path, f.uri, f.mime, ctl.signal, report);
        uploaded.push(path);
        out.push({ kind: 'file', path, mime: f.mime, name: f.name, size_bytes: int(f.size) });
      }
      done += weight(f);
      report(0);
    }
  } catch (e) {
    if (uploaded.length) void need().storage.from(bucket).remove(uploaded);
    throw e;
  }
  return out;
}

/** Uploads, then sends. If the send is refused, the files it would have owned are removed. */
export async function sendWithAttachments<T>(
  bucket: 'message-media' | 'dm-media',
  prefix: string,
  files: Attachment[],
  ctl: UploadControl | undefined,
  send: (media: MediaPayload[]) => Promise<T>,
): Promise<T> {
  const media = await uploadAttachments(bucket, prefix, files, ctl);
  try {
    return await send(media);
  } catch (e) {
    const paths = media.flatMap((m) => [m.path, m.poster_path]).filter((p): p is string => !!p);
    if (paths.length) void need().storage.from(bucket).remove(paths);
    throw e;
  }
}

/* ---------------------------------------------------------------- */
/* Reading                                                          */
/* ---------------------------------------------------------------- */

export const MEDIA_COLUMNS =
  'path, kind, mime, width, height, sort, name, size_bytes, duration_ms, poster_path, url, preview_url';

export type MediaRow = {
  path: string | null;
  kind: string;
  mime: string | null;
  width: number | null;
  height: number | null;
  name: string | null;
  size_bytes: number | null;
  duration_ms: number | null;
  poster_path: string | null;
  url: string | null;
  preview_url: string | null;
};

/** Signs every stored file once per page. */
export async function signMedia(
  db: Db,
  bucket: string,
  rows: MediaRow[],
): Promise<(row: MediaRow) => Media> {
  const paths = [
    ...new Set(rows.flatMap((r) => [r.path, r.poster_path]).filter((p): p is string => !!p)),
  ];
  const signed = paths.length
    ? ((await db.storage.from(bucket).createSignedUrls(paths, 60 * 60)).data ?? [])
    : [];
  const urlFor = new Map(signed.map((s) => [s.path ?? '', s.signedUrl]));
  return (r) => ({
    kind: (['image', 'video', 'video_note', 'gif', 'file', 'card'].includes(r.kind)
      ? r.kind
      : 'image') as Media['kind'],
    path: r.path,
    url: r.kind === 'gif' || r.kind === 'card' ? r.url : r.path ? (urlFor.get(r.path) ?? null) : null,
    posterUrl: r.poster_path ? (urlFor.get(r.poster_path) ?? null) : null,
    previewUrl: r.preview_url,
    width: r.width,
    height: r.height,
    name: r.name,
    size: r.size_bytes,
    mime: r.mime,
    durationMs: r.duration_ms,
  });
}

/** Human text for an upload / attach failure, or null when it isn't one. Logs the raw message. */
export function attachmentError(message?: string | null): string | null {
  if (message === 'upload_cancelled') return 'Upload cancelled.';
  if (message) console.warn('[attachments]', message);
  switch (message) {
    case 'file_too_large':
      return 'That file is too big to send. Try a shorter or smaller one.';
    case 'unsupported_type':
      return 'That file type can\u2019t be sent.';
    case 'too_many_images':
      return `Up to ${MAX_ATTACHMENTS} attachments per message.`;
    case 'bad_gif':
      return 'That GIF can\u2019t be sent.';
    case 'bad_media':
    case 'bad_media_path':
      return 'That attachment can\u2019t be sent. Try picking it again.';
    case 'video_note_too_long':
      return 'Video messages can be up to a minute.';
    case 'camera_denied':
      return 'Camera access is off. Turn it on in Settings to take photos.';
    case 'microphone_denied':
      return 'Microphone access is off. Turn it on in Settings to record video with sound.';
    case 'camera_unavailable':
      return 'The camera isn\u2019t available right now. Update the app or try again.';
    case 'recording_failed':
      return 'Couldn\u2019t record that video. Try again.';
    case 'media_library_unavailable':
      return 'Update the app to add photos from Recent.';
    case 'not_signed_in':
      return 'You\u2019re signed out. Sign in and try again.';
  }
  if (!message) return null;
  if (/^network|network request failed|timed? ?out|offline/i.test(message)) {
    return 'The upload didn\u2019t go through. Check your connection and try again.';
  }
  if (message.startsWith('upload_failed')) return 'The upload didn\u2019t finish. Try again.';
  return null;
}

export function formatBytes(n: number | null | undefined): string {
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024)
    return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
