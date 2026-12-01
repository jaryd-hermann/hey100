import Link from 'next/link';
import { notFound } from 'next/navigation';

import { adminSession } from '@/lib/supabaseServer';
import { db } from '@/lib/waitlist';

import { ago } from '../ui';

type Row = {
  id: number;
  email: string;
  joined_at: string;
  product_url: string | null;
  revenue_band: string | null;
  phone: string | null;
  social: string | null;
  social_platform: string | null;
  source: string | null;
  referrals: number;
  applied_at: string | null;
};

const FILTERS = [
  ['all', 'All'],
  ['applied', 'Applied'],
  ['started', 'Didn’t finish'],
] as const;
type Filter = (typeof FILTERS)[number][0];

const STEPS = ['Email', 'Link', 'Band', 'Phone', 'Social'];
const stepsDone = (r: Row) => 1 + [r.product_url, r.revenue_band, r.phone, r.social].filter(Boolean).length;
const safe = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);
const PHONES: Record<string, string> = { ios: 'iPhone', android: 'Android' };

export default async function Signups({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  if (!(await adminSession()).session) notFound();
  const sp = await searchParams;
  const q = (sp.q ?? '').trim();
  const f: Filter = FILTERS.some(([k]) => k === sp.f) ? (sp.f as Filter) : 'all';
  const like = `%${q}%`;

  const sql = db();
  const [counts] = await sql`
    SELECT count(*)::int AS total,
           count(applied_at)::int AS applied,
           count(*) FILTER (WHERE joined_at > now() - interval '1 day')::int AS day,
           count(*) FILTER (WHERE joined_at > now() - interval '7 days')::int AS week
    FROM waitlist`;
  const rows = (await sql`
    SELECT id, email, joined_at, product_url, revenue_band, phone, social, social_platform, source, referrals, applied_at
    FROM waitlist
    WHERE (${q} = '' OR email ILIKE ${like} OR product_url ILIKE ${like} OR social ILIKE ${like})
      AND (${f} = 'all' OR (${f} = 'applied' AND applied_at IS NOT NULL) OR (${f} = 'started' AND applied_at IS NULL))
    ORDER BY joined_at DESC
    LIMIT 500`) as Row[];

  const href = (next: Filter) => `/admin/signups?f=${next}${q ? `&q=${encodeURIComponent(q)}` : ''}`;

  return (
    <>
      <h1>Sign-ups</h1>
      <p className="adm-muted">Everyone who entered an email on htg.chat (and the old Hey100 waitlist), newest first.</p>
      <div className="adm-grid">
        <div className="adm-stat"><span className="adm-muted">Total</span><b>{counts.total}</b></div>
        <div className="adm-stat"><span className="adm-muted">Finished applying</span><b>{counts.applied}</b></div>
        <div className="adm-stat"><span className="adm-muted">Last 24h</span><b>{counts.day}</b></div>
        <div className="adm-stat"><span className="adm-muted">Last 7 days</span><b>{counts.week}</b></div>
      </div>
      <div className="adm-between" style={{ marginBottom: 14 }}>
        <div className="adm-tabs" style={{ marginBottom: 0 }}>
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={href(k)} className={k === f ? 'on' : undefined}>{label}</Link>
          ))}
        </div>
        <form className="adm-row">
          <input type="hidden" name="f" value={f} />
          <input className="adm-input" name="q" defaultValue={q} placeholder="Email, link or social" />
          <button className="adm-btn">Search</button>
        </form>
      </div>
      {rows.length === 0 ? <p className="adm-muted">No one matches.</p> : null}
      <table className="adm-table">
        <thead>
          <tr>
            <th>Email</th>
            <th>Product</th>
            <th>Band</th>
            <th>Phone</th>
            <th>Social</th>
            <th>Progress</th>
            <th>Signed up</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const done = stepsDone(r);
            return (
              <tr key={r.id}>
                <td>
                  <a href={`mailto:${r.email}`}>{r.email}</a>
                  {r.referrals > 0 ? <div className="adm-muted">{r.referrals} referrals</div> : null}
                </td>
                <td>{safe(r.product_url) ? <a href={r.product_url!} target="_blank" rel="noreferrer">{r.product_url!.replace(/^https?:\/\/(www\.)?/, '')}</a> : r.product_url ?? <span className="adm-muted">—</span>}</td>
                <td>{r.revenue_band ? <span className="adm-pill">{r.revenue_band}</span> : <span className="adm-muted">—</span>}</td>
                <td>{r.phone ? PHONES[r.phone] ?? r.phone : <span className="adm-muted">—</span>}</td>
                <td>
                  {safe(r.social) ? (
                    <a href={r.social!} target="_blank" rel="noreferrer">{r.social_platform ?? 'link'}</a>
                  ) : r.social ? (
                    r.social
                  ) : (
                    <span className="adm-muted">—</span>
                  )}
                </td>
                <td>
                  {r.applied_at ? (
                    <span className="adm-pill green">applied {ago(new Date(r.applied_at).toISOString())}</span>
                  ) : (
                    <span className="adm-pill yellow">{done}/5 · stopped at {STEPS[done] ?? 'submit'}</span>
                  )}
                </td>
                <td className="adm-muted" title={new Date(r.joined_at).toISOString()}>{ago(new Date(r.joined_at).toISOString())}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
