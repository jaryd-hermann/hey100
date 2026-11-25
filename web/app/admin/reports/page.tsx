import Link from 'next/link';

import { adminRpc } from '@/lib/supabaseServer';

import { resolveReport } from '../actions';
import { ago, Back, Flash, PersonLine, type Person } from '../ui';

type Report = {
  id: string;
  created_at: string;
  status: 'open' | 'actioned' | 'dismissed';
  action: string | null;
  reason: string;
  note: string | null;
  target_type: 'user' | 'message' | 'dm_message' | 'group' | 'question';
  target_id: string;
  target: { body?: string; kind?: string; group_label?: string; hidden?: boolean; deleted?: boolean; media?: string[]; status?: string } | null;
  reporter: Person;
  subject: Person;
  resolved_at: string | null;
  same_target: number;
};

const TABS = ['open', 'actioned', 'dismissed', 'all'] as const;

export default async function Reports({ searchParams }: { searchParams: Promise<{ status?: string; error?: string }> }) {
  const sp = await searchParams;
  const status = TABS.includes(sp.status as (typeof TABS)[number]) ? (sp.status as string) : 'open';
  const reports = await adminRpc<Report[]>('admin_reports', { p_status: status });
  const here = `/admin/reports?status=${status}`;

  return (
    <>
      <h1>Reports</h1>
      <div className="adm-tabs">
        {TABS.map((t) => (
          <Link key={t} href={`/admin/reports?status=${t}`} className={t === status ? 'on' : ''}>
            {t}
          </Link>
        ))}
      </div>
      <Flash error={sp.error} />
      {reports.length === 0 ? <p className="adm-muted">Nothing here.</p> : null}
      {reports.map((r) => (
        <div key={r.id} className="adm-card">
          <div className="adm-between">
            <div className="adm-row">
              <span className="adm-pill yellow">{r.reason.replace(/_/g, ' ')}</span>
              <span className="adm-pill">{r.target_type.replace('_', ' ')}</span>
              {r.target?.group_label ? <span className="adm-muted">{r.target.group_label}</span> : null}
              {r.same_target > 1 ? <span className="adm-pill red">{r.same_target} reports on this</span> : null}
            </div>
            <span className="adm-muted">{ago(r.created_at)}</span>
          </div>

          {r.target?.body !== undefined ? (
            <div className="adm-quote">
              {r.target.body || <em className="adm-muted">(empty)</em>}
              {r.target.media?.length ? <div className="adm-muted">+ {r.target.media.length} image(s)</div> : null}
              {r.target.hidden ? <div className="adm-pill red">hidden</div> : null}
              {r.target.deleted ? <div className="adm-pill">deleted by author</div> : null}
            </div>
          ) : null}

          <div className="adm-stack">
            <div>
              <span className="adm-muted">About: </span>
              <PersonLine person={r.subject} />
            </div>
            <div>
              <span className="adm-muted">From: </span>
              <PersonLine person={r.reporter} />
            </div>
            {r.note ? <div className="adm-muted">“{r.note}”</div> : null}
          </div>

          {r.status === 'open' ? (
            <form action={resolveReport} className="adm-row" style={{ marginTop: 10 }}>
              <Back to={here} />
              <input type="hidden" name="report" value={r.id} />
              <input className="adm-input" name="note" placeholder="Note (optional)" style={{ flex: 1 }} />
              {['message', 'dm_message', 'question'].includes(r.target_type) ? (
                <button className="adm-btn" name="action" value="hide">
                  Hide
                </button>
              ) : null}
              {r.subject && r.target_type !== 'dm_message' ? (
                <button className="adm-btn adm-danger" name="action" value="remove_from_group">
                  Remove from group
                </button>
              ) : null}
              {r.subject && !r.subject.is_official ? (
                <button className="adm-btn adm-danger" name="action" value="ban">
                  Ban
                </button>
              ) : null}
              <button className="adm-btn" name="action" value="dismiss">
                Dismiss
              </button>
            </form>
          ) : (
            <p className="adm-muted" style={{ marginTop: 8 }}>
              {r.status} · {r.action} · {ago(r.resolved_at)}
            </p>
          )}
        </div>
      ))}
    </>
  );
}
