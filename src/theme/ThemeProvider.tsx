import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance } from 'react-native';

import { setColorTheme } from './color';
import { palettes, shadow, type Palette, type ShadowStyle, type ThemeName } from './tokens';

type ThemeValue = {
  name: ThemeName;
  c: Palette;
  shadow: ShadowStyle;
  isDark: boolean;
  setTheme: (name: ThemeName) => void;
};

const STORAGE_KEY = 'htg.theme';

const value = (name: ThemeName, setTheme: (name: ThemeName) => void): ThemeValue => ({
  name,
  c: palettes[name],
  shadow: shadow[name],
  isDark: name === 'dark',
  setTheme,
});

const noop = () => {};
const DARK = value('dark', noop);

const ThemeContext = createContext<ThemeValue>(DARK);

/** Status bar text colour that reads on the current theme's background. */
export function statusBarFor(name: ThemeName): 'light' | 'dark' {
  return name === 'dark' ? 'light' : 'dark';
}

function apply(name: ThemeName) {
  setColorTheme(name);
  try {
    Appearance.setColorScheme(name);
  } catch {
    // Older runtimes: native chrome stays dark.
  }
}

/** Dark by default; Settings → Theme switches to light and remembers it on this device. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [name, setName] = useState<ThemeName>('dark');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!live) return;
        const next: ThemeName = saved === 'light' ? 'light' : 'dark';
        apply(next);
        setName(next);
      })
      .catch(() => {})
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  const setTheme = useCallback((next: ThemeName) => {
    apply(next);
    setName(next);
    void AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  }, []);

  const v = useMemo(() => value(name, setTheme), [name, setTheme]);
  if (!ready) return null;
  return <ThemeContext.Provider value={v}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}

/** Screens designed dark-only (welcome, onboarding, paywall) keep the dark palette in light mode. */
export function ForceDark({ children }: { children: React.ReactNode }) {
  const parent = useTheme();
  const v = useMemo(() => ({ ...DARK, setTheme: parent.setTheme }), [parent.setTheme]);
  return <ThemeContext.Provider value={v}>{children}</ThemeContext.Provider>;
}

/** Paints one screen with a different palette, e.g. a full-bleed onboarding step. */
export function ThemeOverride({
  c,
  isDark,
  children,
}: {
  c: Partial<Palette>;
  isDark?: boolean;
  children: React.ReactNode;
}) {
  const parent = useTheme();
  const v = useMemo<ThemeValue>(
    () => ({
      ...parent,
      c: { ...parent.c, ...c },
      isDark: isDark ?? parent.isDark,
    }),
    [parent, c, isDark],
  );
  return <ThemeContext.Provider value={v}>{children}</ThemeContext.Provider>;
}
