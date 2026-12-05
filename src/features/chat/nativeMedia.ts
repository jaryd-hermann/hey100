import { requireOptionalNativeModule } from 'expo';
import type * as CameraModule from 'expo-camera';
import type * as DocumentPickerModule from 'expo-document-picker';
import type * as MediaLibraryModule from 'expo-media-library';
import type * as VideoThumbnailsModule from 'expo-video-thumbnails';

/**
 * These packages throw on import when the binary predates them, so they load
 * only once the native module is known to exist. Older builds still get the
 * drawer, minus the Recent grid, posters and the Files picker.
 */
export function mediaLibrary(): typeof MediaLibraryModule | null {
  return requireOptionalNativeModule('ExpoMediaLibrary') ? require('expo-media-library') : null;
}

export function videoThumbnails(): typeof VideoThumbnailsModule | null {
  return requireOptionalNativeModule('ExpoVideoThumbnails')
    ? require('expo-video-thumbnails')
    : null;
}

export function documentPicker(): typeof DocumentPickerModule | null {
  return requireOptionalNativeModule('ExpoDocumentPicker') ? require('expo-document-picker') : null;
}

export function camera(): typeof CameraModule | null {
  return requireOptionalNativeModule('ExpoCamera') ? require('expo-camera') : null;
}
