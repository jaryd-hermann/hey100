import Link from 'next/link';

import { adminRpc } from '@/lib/supabaseServer';

import { ago } from './ui';

type Overview = {
  open_reports: number;
  oldest_open_report_at: string | null;
  reports_last_hour: number;
  blocks_7d: number;
  users: number;
  onboarded: number;
  paying: number;
  banned: number;
  groups: number;
  answers_today: number;
  open_proposals: number;
  unread_official: number;
};

export default async function AdminHome() {
  const o = await adminRpc<Overview>('admin_overview');
  const overdue = !!o.oldest_open_report_at && Date.now() - new Date(o.oldest_open_report_at).getTime() > 20 * 3600 * 1000;

  return (
    <>
      <h1>Today</h1>
      <div className="adm-grid">
        <Stat href="/admin/reports" label="Open reports" value={o.open_reports} alert={overdue} sub={o.oldest_open_report_at ? `oldest ${ago(o.oldest_open_report_at)}` : 'all clear'} />
        <Stat href="/admin/inbox" label="Unread in Jaryd inbox" value={o.unread_official} />
        <Stat href="/admin/blocks" label="Blocks, 7 days" value={o.blocks_7d} />
        <Stat href="/admin/groups" label="Split proposals" value={o.open_proposals} />
        <Stat href="/admin/users" label="Users" value={o.users} sub={`${o.onboarded} onboarded · ${o.paying} paying · ${o.banned} banned`} />
        <Stat href="/admin/groups" label="Active groups" value={o.groups} />
        <Stat href="/admin/questions" label="Answers, 24h" value={o.answers_today} />
      </div>
      {overdue ? <p className="adm-flash">A report has been open for over 20 hours. Apple expects action within 24.</p> : null}
    </>
  );
}

function Stat({ href, label, value, sub, alert }: { href: string; label: string; value: number; sub?: string; alert?: boolean }) {
  return (
    <Link href={href} className={`adm-stat${alert ? ' alert' : ''}`}>
      <span className="adm-muted">{label}</span>
      <b>{value}</b>
      {sub ? <span className="adm-muted">{sub}</span> : null}
    </Link>
  );
}
