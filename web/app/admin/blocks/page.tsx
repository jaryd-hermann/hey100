import { adminRpc } from '@/lib/supabaseServer';

import { banUser } from '../actions';
import { ago, Back, Flash, PersonLine, type Person } from '../ui';

type Signal = {
  person: Person;
  blocked_by: number;
  blocked_last_7d: number;
  last_at: string;
  blockers: { id: string; name: string | null; at: string }[];
};

export default async function Blocks({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const signals = await adminRpc<Signal[]>('admin_block_signals');

  return (
    <>
      <h1>Block signals</h1>
      <p className="adm-muted">People others have blocked, most-blocked first. Several blocks with no report is worth a look.</p>
      <Flash error={sp.error} />
      {signals.length === 0 ? <p className="adm-muted">No blocks yet.</p> : null}
      <table className="adm-table">
        <thead>
          <tr>
            <th>Person</th>
            <th>Blocked by</th>
            <th>7 days</th>
            <th>Last</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {signals.map((s) => (
            <tr key={s.person?.id ?? s.last_at}>
              <td>
                <PersonLine person={s.person} />
                <div className="adm-muted">{s.blockers.map((b) => b.name ?? 'No name').join(', ')}</div>
              </td>
              <td className="adm-mono">{s.blocked_by}</td>
              <td className="adm-mono">{s.blocked_last_7d}</td>
              <td>{ago(s.last_at)}</td>
              <td>
                {s.person && !s.person.banned_at && !s.person.is_official ? (
                  <form action={banUser} className="adm-row">
                    <Back to="/admin/blocks" />
                    <input type="hidden" name="user" value={s.person.id} />
                    <input type="hidden" name="note" value={`From block signals (${s.blocked_by} blocks)`} />
                    <button className="adm-btn adm-small adm-danger">Ban</button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
