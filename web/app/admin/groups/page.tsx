import { adminRpc } from '@/lib/supabaseServer';

import { applySplit, dismissSplit, runSplits } from '../actions';
import { ago, Back, bandLabel, Flash } from '../ui';

type Groups = {
  groups: {
    id: string;
    label: string;
    band_id: string;
    kind: string;
    category: string | null;
    cohort: number;
    status: string;
    timezone: string;
    member_count: number;
    answers_7d: number;
    today: string | null;
    category_mix: Record<string, number>;
  }[];
  proposals: {
    id: string;
    band_id: string;
    source_label: string;
    plan: unknown;
    created_at: string;
  }[];
  settings: Record<string, unknown>;
};

export default async function GroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const sp = await searchParams;
  const data = await adminRpc<Groups>('admin_groups');

  return (
    <>
      <h1>Groups</h1>
      <Flash error={sp.error} />
      <p className="adm-muted adm-mono">
        {Object.entries(data.settings ?? {})
          .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
          .join(' · ')}
      </p>

      <form action={runSplits}>
        <Back to="/admin/groups" />
        <button className="adm-btn adm-small">Check for splits now</button>
      </form>

      {data.proposals.length > 0 ? (
        <>
          <h2>Split proposals</h2>
          {data.proposals.map((p) => (
            <div key={p.id} className="adm-card">
              <div className="adm-between">
                <strong>
                  {p.source_label} <span className="adm-muted">· {bandLabel(p.band_id)}</span>
                </strong>
                <span className="adm-muted">{ago(p.created_at)}</span>
              </div>
              <pre className="adm-mono adm-small" style={{ whiteSpace: 'pre-wrap' }}>
                {JSON.stringify(p.plan, null, 2)}
              </pre>
              <div style={{ display: 'flex', gap: 8 }}>
                <form action={applySplit}>
                  <Back to="/admin/groups" />
                  <input type="hidden" name="proposal" value={p.id} />
                  <button className="adm-btn adm-small">Apply split</button>
                </form>
                <form action={dismissSplit}>
                  <Back to="/admin/groups" />
                  <input type="hidden" name="proposal" value={p.id} />
                  <button className="adm-btn adm-small">Dismiss</button>
                </form>
              </div>
            </div>
          ))}
        </>
      ) : null}

      <table className="adm-table">
        <thead>
          <tr>
            <th>Group</th>
            <th>Members</th>
            <th>Answers 7d</th>
            <th>Mix</th>
            <th>Today</th>
          </tr>
        </thead>
        <tbody>
          {data.groups.map((g) => (
            <tr key={g.id} style={g.status !== 'active' ? { opacity: 0.5 } : undefined}>
              <td>
                <strong>{g.label}</strong>
                <div className="adm-muted adm-small">
                  {g.kind} · {g.timezone}
                  {g.status !== 'active' ? ` · ${g.status}` : ''}
                </div>
              </td>
              <td className="adm-mono">{g.member_count}</td>
              <td className="adm-mono">{g.answers_7d}</td>
              <td className="adm-small">
                {Object.entries(g.category_mix)
                  .map(([c, n]) => `${c} ${n}`)
                  .join(', ')}
              </td>
              <td className="adm-small">{g.today ?? <span className="adm-muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
