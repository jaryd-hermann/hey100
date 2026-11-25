import { Alert } from 'react-native';

export const SOCIALS = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'x', label: 'X' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'substack', label: 'Substack' },
  { id: 'linkedin', label: 'LinkedIn' },
] as const;

export type Socials = Record<string, string>;

const bare = (h: string) => h.replace(/^@/, '');
const asUrl = (h: string) => (/^https?:\/\//i.test(h) ? h : null);

const BUILD: Record<string, (handle: string) => string> = {
  instagram: (h) => asUrl(h) ?? `https://instagram.com/${bare(h)}`,
  x: (h) => asUrl(h) ?? `https://x.com/${bare(h)}`,
  tiktok: (h) => asUrl(h) ?? `https://www.tiktok.com/@${bare(h)}`,
  substack: (h) => asUrl(h) ?? `https://${bare(h).replace(/\.substack\.com$/, '')}.substack.com`,
  linkedin: (h) => asUrl(h) ?? `https://www.linkedin.com/in/${bare(h)}`,
  github: (h) => asUrl(h) ?? `https://github.com/${bare(h)}`,
};

export function socialUrl(key: string, handle: string): string {
  return (BUILD[key] ?? ((h: string) => asUrl(h) ?? `https://${h}`))(handle);
}

export function socialLabel(key: string): string {
  return SOCIALS.find((s) => s.id === key)?.label ?? key;
}

/** Prompt for one handle; Remove clears it. */
export function editSocial(id: string, label: string, socials: Socials, onChange: (next: Socials) => void): void {
  Alert.prompt(
    label,
    'Your handle or profile link.',
    [
      ...(socials[id]
        ? [{ text: 'Remove', style: 'destructive' as const, onPress: () => onChange(Object.fromEntries(Object.entries(socials).filter(([k]) => k !== id))) }]
        : []),
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Save',
        onPress: (value?: string) => {
          const handle = (value ?? '').trim().replace(/^@/, '');
          if (handle) onChange({ ...socials, [id]: handle.slice(0, 100) });
        },
      },
    ],
    'plain-text',
    socials[id] ?? '',
  );
}
