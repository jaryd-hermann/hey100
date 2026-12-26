import type { ThemeName } from './tokens';

/** How a colour is used: text/icons, fills, or hairlines and strokes. */
export type ColorRole = 'fg' | 'bg' | 'line';

let current: ThemeName = 'dark';
const cache = new Map<string, string>();

export function setColorTheme(name: ThemeName): void {
  if (name === current) return;
  current = name;
  cache.clear();
}

export function colorTheme(): ThemeName {
  return current;
}

type Rgba = { r: number; g: number; b: number; a: number };

function parse(color: string): Rgba | null {
  const s = color.trim();
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (!m) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}

const hex = (v: number) =>
  Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0');

function format({ r, g, b, a }: Rgba): string {
  if (a >= 1) return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})`;
}

/** WCAG relative luminance, 0–1. */
function luminance({ r, g, b }: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Moves a grey to a new lightness, keeping its slight tint. */
function toLightness(c: Rgba, target: number): Rgba {
  const shift = target - (c.r + c.g + c.b) / 3;
  return { ...c, r: c.r + shift, g: c.g + shift, b: c.b + shift };
}

/** Dark ↔ light flip anchored so the app background #0E100F becomes #FFFFFF. */
const flipped = (l: number) => Math.max(14, Math.min(255, 269 - l));

function toLight(color: string, role: ColorRole): string {
  const c = parse(color);
  if (!c) return color;
  const l = (c.r + c.g + c.b) / 3;
  const neutral = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) <= 28;

  if (!neutral) {
    // In light mode, yellow (#FFFF00 / htg.yours) becomes cobalt blue (#0000EB).
    if (c.r >= 245 && c.g >= 245 && c.b <= 15) {
      return format({ r: 0, g: 0, b: 235, a: c.a });
    }
    if (role !== 'fg') return color;
    // Neon text on dark (#00FF00, #00FFFF) would vanish on white.
    const y = luminance(c);
    if (y <= 0.4) return color;
    const k = Math.pow(0.18 / y, 1 / 2.2);
    return format({ ...c, r: c.r * k, g: c.g * k, b: c.b * k });
  }

  // Scrims and shadows stay dark.
  if (c.a < 1 && l < 8) return color;

  // The app background and anything as dark becomes pure white; white text becomes the dark ink.
  if (role === 'bg' && l <= 20) return format({ r: 255, g: 255, b: 255, a: c.a });
  if (role !== 'bg' && c.a >= 1 && l >= 250) return '#0E100F';

  if (role === 'bg' && c.a >= 1) {
    // Dark surfaces go light; light fills (white pills, selected chips) stay light but visible on white.
    return format(l < 128 ? toLightness(c, flipped(l)) : toLightness(c, Math.min(l, 226)));
  }
  if (role === 'fg' && c.a >= 1 && l < 128) {
    // Dark ink already sits on a bright fill (yellow, green, white pill), which stays bright.
    return color;
  }
  return format(toLightness(c, flipped(l)));
}

/**
 * Theme a hard-coded colour. Dark is the design source, so it is returned as is;
 * light flips neutrals and darkens neon text. Call during render: the tree
 * remounts when the theme changes.
 */
export function tc(color: string, role: ColorRole = 'bg'): string {
  if (current === 'dark' || typeof color !== 'string') return color;
  const key = `${role}|${color}`;
  let out = cache.get(key);
  if (out === undefined) {
    out = toLight(color, role);
    cache.set(key, out);
  }
  return out;
}

/** Contrasting ink on `htg.yours` fills: dark on yellow (dark mode), white on #0000EB (light mode). */
export function onYours(darkInk = '#111111', lightInk = '#FFFFFF'): string {
  return current === 'dark' ? darkInk : lightInk;
}
