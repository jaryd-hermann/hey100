import { adminRpc } from '@/lib/supabaseServer';

import { addCandidate, editQuestion, updateCandidate } from '../actions';
import { Back, Flash } from '../ui';

type Board = {
  group_id: string;
  label: string;
  timezone: string;
  member_count: number;
  for_date: string;
  closes_at: string;
  today: { id: string; date: string; text: string; source: string; edited_at: string | null } | null;
  candidates: {
    id: string;
    text: string;
    source: 'member' | 'ai' | 'admin';
    author_name: string | null;
    votes: number;
    pinned: boolean;
    status: 'open' | 'vetoed' | 'picked' | 'expired';
    hidden: boolean;
    ai_rationale: string | null;
    ai_rank: number | null;
  }[];
};

const HERE = '/admin/questions';

export default async function Questions({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const boards = await adminRpc<Board[]>('admin_question_board');

  return (
    <>
      <h1>Questions</h1>
      <p className="adm-muted">
        Tomorrow’s pick at each group’s local midnight: pinned, then most votes, then AI rank. Members see AI and admin picks without a label.
      </p>
      <Flash error={sp.error} />
      {boards.map((b) => (
        <div key={b.group_id} className="adm-card">
          <div className="adm-between">
            <strong>{b.label}</strong>
            <span className="adm-muted">
              {b.member_count} members · {b.timezone} · closes {new Date(b.closes_at).toLocaleString()}
            </span>
          </div>

          {b.today ? (
            <form action={editQuestion} className="adm-row" style={{ margin: '10px 0' }}>
              <Back to={HERE} />
              <input type="hidden" name="day" value={b.today.id} />
              <span className="adm-pill green">today</span>
              <input className="adm-input" name="text" defaultValue={b.today.text} maxLength={140} style={{ flex: 1 }} />
              <button className="adm-btn adm-small">Save wording</button>
            </form>
          ) : (
            <p className="adm-muted">No question today yet.</p>
          )}

          <table className="adm-table">
            <tbody>
              {b.candidates.map((c) => (
                <tr key={c.id} style={c.status === 'vetoed' || c.hidden ? { opacity: 0.5 } : undefined}>
                  <td style={{ width: '55%' }}>
                    <form action={updateCandidate} className="adm-row">
                      <Back to={HERE} />
                      <input type="hidden" name="candidate" value={c.id} />
                      <input className="adm-input" name="text" defaultValue={c.text} maxLength={140} style={{ flex: 1 }} />
                      <button className="adm-btn adm-small" name="action" value="edit">
                        Save
                      </button>
                    </form>
                    {c.ai_rationale ? <div className="adm-muted adm-small">AI #{c.ai_rank}: {c.ai_rationale}</div> : null}
                  </td>
                  <td>
                    <span className="adm-pill">{c.source === 'member' ? (c.author_name ?? 'member') : c.source}</span>
                    {c.pinned ? <span className="adm-pill green">pinned</span> : null}
                    {c.status !== 'open' ? <span className="adm-pill red">{c.status}</span> : null}
                    {c.hidden ? <span className="adm-pill red">hidden</span> : null}
                  </td>
                  <td className="adm-mono">{c.votes} votes</td>
                  <td>
                    <form action={updateCandidate} className="adm-row">
                      <Back to={HERE} />
                      <input type="hidden" name="candidate" value={c.id} />
                      {c.pinned ? (
                        <button className="adm-btn adm-small" name="action" value="unpin">
                          Unpin
                        </button>
                      ) : (
                        <button className="adm-btn adm-small" name="action" value="pin">
                          Pin
                        </button>
                      )}
                      {c.status === 'vetoed' ? (
                        <button className="adm-btn adm-small" name="action" value="restore">
                          Restore
                        </button>
                      ) : (
                        <button className="adm-btn adm-small adm-danger" name="action" value="veto">
                          Veto
                        </button>
                      )}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {b.candidates.length === 0 ? <p className="adm-muted">No candidates for {b.for_date} yet.</p> : null}

          <form action={addCandidate} className="adm-row" style={{ marginTop: 10 }}>
            <Back to={HERE} />
            <input type="hidden" name="group" value={b.group_id} />
            <input className="adm-input" name="text" placeholder={`Add a question for ${b.for_date}`} maxLength={140} required style={{ flex: 1 }} />
            <label className="adm-row adm-small">
              <input type="checkbox" name="pin" /> pin
            </label>
            <button className="adm-btn adm-small adm-primary">Add</button>
          </form>
        </div>
      ))}
    </>
  );
}
