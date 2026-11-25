export const SOCIALS = [
  { id: 'instagram', label: 'Instagram', prefix: 'instagram.com/', suffix: '' },
  { id: 'x', label: 'X', prefix: 'x.com/', suffix: '' },
  { id: 'tiktok', label: 'TikTok', prefix: 'tiktok.com/@', suffix: '' },
  { id: 'substack', label: 'Substack', prefix: '', suffix: '.substack.com' },
  { id: 'linkedin', label: 'LinkedIn', prefix: 'linkedin.com/in/', suffix: '' },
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

/** Reduces whatever was typed or pasted (a full link, `@name`, `name`) to the handle. */
export function toHandle(id: string, input: string): string {
  let h = input.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  if (id === 'substack') {
    h = h.replace(/^substack\.com\/@/i, '').split(/[/?#]/)[0].replace(/\.substack\.com$/i, '');
  } else {
    h = h
      .replace(/^(instagram\.com|x\.com|twitter\.com|tiktok\.com|linkedin\.com\/in)\//i, '')
      .split(/[/?#]/)[0];
  }
  return h.replace(/^@/, '').slice(0, 100);
}
