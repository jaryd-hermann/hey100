import { adminRpc } from '@/lib/supabaseServer';

import { ago, PersonLine, type Person } from '../ui';

type Entry = {
  id: string;
  created_at: string;
  action: string;
  target_type: string;
  target_id: string;
  report_id: string | null;
  note: string | null;
  admin_name: string | null;
  subject: Person;
};

export default async function Log() {
  const log = await adminRpc<Entry[]>('admin_moderation_log');
  return (
    <>
      <h1>Moderation log</h1>
      {log.length === 0 ? <p className="adm-muted">No actions yet.</p> : null}
      <table className="adm-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Action</th>
            <th>Target</th>
            <th>Note</th>
            <th>By</th>
          </tr>
        </thead>
        <tbody>
          {log.map((e) => (
            <tr key={e.id}>
              <td>{ago(e.created_at)}</td>
              <td>
                <span className="adm-pill">{e.action.replace(/_/g, ' ')}</span>
              </td>
              <td>{e.subject ? <PersonLine person={e.subject} /> : <span className="adm-muted adm-mono">{e.target_type} {e.target_id.slice(0, 8)}</span>}</td>
              <td>{e.note ?? ''}</td>
              <td>{e.admin_name ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
