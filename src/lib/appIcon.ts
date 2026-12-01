import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ImageSource } from 'expo-image';

const KEY = 'htg.app-icon';
const PRIMARY = 'default';

export type AppIconChoice = {
  /** Null is the primary icon baked into the binary. */
  native: string | null;
  label: string;
  source: ImageSource;
};

/** Names match the `expo-alternate-app-icons` entries in app.config.ts. */
export const APP_ICONS: AppIconChoice[] = [
  { native: null, label: 'Black', source: require('../../assets/images/app-icons/htg-black.png') },
  { native: 'White', label: 'White', source: require('../../assets/images/app-icons/htg-white.png') },
  { native: 'Grey', label: 'Grey', source: require('../../assets/images/app-icons/htg-grey.png') },
  { native: 'BlackGrid', label: 'Grid', source: require('../../assets/images/app-icons/htg-black-grid.png') },
];

type IconApi = {
  setAlternateAppIcon: (name: string | null) => Promise<string | null>;
  getAppIconName: () => string | null;
};

/** Reads the native module if this binary was built with it. Never imports the
 *  package: that import throws when the current dev client lacks the module. */
function iconApi(): IconApi | null {
  const modules = (globalThis as { expo?: { modules?: Record<string, Partial<IconApi>> } }).expo
    ?.modules;
  const native = modules?.ExpoAlternateAppIcons;
  if (!native?.setAlternateAppIcon || !native.getAppIconName) return null;
  return native as IconApi;
}

const known = (name: string | null | undefined) => APP_ICONS.some((icon) => icon.native === name);

export async function savedAppIcon(): Promise<string | null> {
  const stored = await AsyncStorage.getItem(KEY);
  if (stored === PRIMARY) return null;
  if (stored && known(stored)) return stored;
  const live = iconApi()?.getAppIconName() ?? null;
  return known(live) ? live : null;
}

/** Switches the home-screen icon. Null is the primary (black). */
export async function chooseAppIcon(native: string | null): Promise<void> {
  await AsyncStorage.setItem(KEY, native ?? PRIMARY);
  const api = iconApi();
  if (!api) throw new Error('A new app build is needed before the home screen icon can change.');
  await api.setAlternateAppIcon(native);
}

/** Applies a saved choice once the binary includes the alternate icons. An old
 *  Hey100 colour icon still set on the device resets to the primary. */
export async function restoreAppIcon(): Promise<void> {
  const api = iconApi();
  if (!api) return;
  const saved = await savedAppIcon();
  if ((api.getAppIconName() ?? null) === saved) return;
  await api.setAlternateAppIcon(saved);
}
