import Link from 'next/link';

export type Person = {
  id: string;
  name: string | null;
  email: string | null;
  band_id: string | null;
  plan: string;
  banned_at: string | null;
  is_official: boolean;
  open_reports: number;
  blocked_by: number;
} | null;

const BANDS: Record<string, string> = {
  pre_revenue: 'Pre-revenue',
  b0_1k: '$0–1k',
  b1_5k: '$1–5k',
  b5_10k: '$5–10k',
  b10_25k: '$10–25k',
  b25_50k: '$25–50k',
  b50k_plus: '$50k+',
};

export const bandLabel = (id: string | null | undefined) => (id ? (BANDS[id] ?? id) : 'No band');

export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const money = (cents: number | null | undefined) =>
  cents == null ? '—' : `$${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

export function PersonLine({ person }: { person: Person }) {
  if (!person) return <span className="adm-muted">Deleted account</span>;
  return (
    <span className="adm-row">
      <Link href={`/admin/users?q=${encodeURIComponent(person.email ?? person.id)}`}>
        <strong>{person.name ?? 'No name'}</strong>
      </Link>
      <span className="adm-muted">{person.email}</span>
      <span className="adm-pill">{bandLabel(person.band_id)}</span>
      <span className="adm-pill">{person.plan}</span>
      {person.banned_at ? <span className="adm-pill red">banned</span> : null}
      {person.open_reports > 0 ? <span className="adm-pill yellow">{person.open_reports} open reports</span> : null}
      {person.blocked_by > 0 ? <span className="adm-pill">blocked by {person.blocked_by}</span> : null}
    </span>
  );
}

const ERRORS: Record<string, string> = {
  forbidden: 'Not allowed.',
  cannot_ban: 'That account can’t be banned.',
  not_banned: 'Not banned.',
  not_a_member: 'Not a member of that group.',
  not_verified: 'No verified revenue to re-check.',
  no_group: 'Couldn’t tell which group to remove them from.',
  no_subject: 'This report has no person attached.',
  bad_length: 'Questions are 5 to 140 characters.',
  blocked_content: 'That text has blocked words.',
  already_closed: 'That candidate is already picked or expired.',
  cannot_dm: 'Can’t message this person.',
  empty: 'Write something first.',
  bad_bounty: 'Bounties need a reward and an end date.',
  bad_action: 'Unknown action.',
  not_found: 'Not found.',
};

export function Flash({ error }: { error?: string }) {
  if (!error) return null;
  return <div className="adm-flash">{ERRORS[error] ?? error}</div>;
}

export const Back = ({ to }: { to: string }) => <input type="hidden" name="back" value={to} />;
