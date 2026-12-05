import Link from 'next/link';

import { serviceClient } from '@/lib/questionAgent';
import { adminRpc } from '@/lib/supabaseServer';

import { peekPoolBoost, peekPoolClose, peekPoolSettings } from '../actions';
import { ago, Back, Flash, money } from '../ui';

type Group = {
  group_id: string;
  label: string;
  gross_cents: number;
  reads: number;
  peekers: number;
  eavesdrop_reads: number;
  boost_cents: number;
  pool_cents: number;
  units: number;
  eligible_units: number;
  eligible_members: number;
};

type Month = {
  month: string;
  pct: number;
  pool_cents: number;
  earned_cents: number;
  closed_at: string;
};

type Boost = {
  id: string;
  group_id: string | null;
  label: string;
  amount_cents: number;
  note: string | null;
  created_at: string;
};

type Data = {
  enabled: boolean;
  pct: number;
  answers_needed: number;
  month: string;
  closed: boolean;
  months: Month[];
  groups: Group[];
  boosts: Boost[];
  all_groups: { group_id: string; label: string }[];
};

type Due = { user_id: string; amount_cents: number; earning_ids: string[]; claim_ids: string[] };

const monthLabel = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

const shiftMonth = (iso: string, by: number) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1)).toISOString().slice(0, 10);
};

/** Earners with Peek Pool money in Monday's Stripe run (service role read, admin already checked). */
async function poolDue(): Promise<Due[]> {
  try {
    const { data } = await serviceClient().rpc('admin_bounty_payouts_due');
    return ((data ?? []) as Due[]).filter((d) => (d.earning_ids ?? []).length > 0);
  } catch {
    return [];
  }
}

/** Peek Pool (D53): share of peek revenue paid to eligible answerers, plus Jaryd's boosts. */
export default async function PeekPoolPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; month?: string }>;
}) {
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}-01$/.test(sp.month) ? sp.month : null;
  const data = await adminRpc<Data>('admin_peek_pool', { p_month: month });
  const due = await poolDue();
  const here = `/admin/peek-pool${month ? `?month=${month}` : ''}`;
  const totals = data.groups.reduce(
    (t, g) => ({
      gross: t.gross + g.gross_cents,
      pool: t.pool + g.pool_cents,
      boost: t.boost + g.boost_cents,
    }),
    { gross: 0, pool: 0, boost: 0 },
  );
  const current = new Date().toISOString().slice(0, 7) === data.month.slice(0, 7);

  return (
    <>
      <h1>Peek Pool</h1>
      <Flash error={sp.error} />

      <div className="adm-grid">
        <div className={`adm-stat${data.enabled ? '' : ' alert'}`}>
          <span className="adm-muted">Pool</span>
          <b>{data.enabled ? 'on' : 'off (admins only)'}</b>
        </div>
        <div className="adm-stat">
          <span className="adm-muted">Share of peek revenue</span>
          <b>{data.pct}%</b>
          <span className="adm-muted adm-small">capped at 50%</span>
        </div>
        <div className="adm-stat">
          <span className="adm-muted">Answers to qualify</span>
          <b>{data.answers_needed}</b>
        </div>
      </div>

      <div className="adm-card">
        <h2>Settings</h2>
        <form action={peekPoolSettings} className="adm-row">
          <Back to={here} />
          <label className="adm-stack">
            <span className="adm-muted adm-small">Pool</span>
            <select className="adm-select" name="enabled" defaultValue={String(data.enabled)}>
              <option value="true">on</option>
              <option value="false">off</option>
            </select>
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Share (%)</span>
            <input
              className="adm-input"
              name="pct"
              type="number"
              min={0}
              max={50}
              required
              defaultValue={data.pct}
              style={{ width: 80 }}
            />
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Answers needed</span>
            <input
              className="adm-input"
              name="answers"
              type="number"
              min={1}
              max={100}
              required
              defaultValue={data.answers_needed}
              style={{ width: 80 }}
            />
          </label>
          <button className="adm-btn adm-primary" style={{ alignSelf: 'flex-end' }}>
            Save
          </button>
        </form>
        <p className="adm-muted adm-small" style={{ marginTop: 8 }}>
          Share changes apply to months not yet closed. Turning the pool on shows it to every Pro
          and Ultimate member; the app flag <code>peek_pool</code> still has to be on too.
        </p>
      </div>

      <div className="adm-between" style={{ marginTop: 20 }}>
        <h2>{monthLabel(data.month)}</h2>
        <div className="adm-row">
          <Link className="adm-btn adm-small" href={`/admin/peek-pool?month=${shiftMonth(data.month, -1)}`}>
            ← Previous
          </Link>
          {!current ? (
            <Link className="adm-btn adm-small" href={`/admin/peek-pool?month=${shiftMonth(data.month, 1)}`}>
              Next →
            </Link>
          ) : null}
          <span className={`adm-pill ${data.closed ? 'green' : 'yellow'}`}>
            {data.closed ? 'closed' : current ? 'live' : 'open'}
          </span>
        </div>
      </div>

      <div className="adm-grid">
        <div className="adm-stat">
          <span className="adm-muted">Peek revenue</span>
          <b>{money(totals.gross)}</b>
        </div>
        <div className="adm-stat">
          <span className="adm-muted">Boosts</span>
          <b>{money(totals.boost)}</b>
        </div>
        <div className="adm-stat">
          <span className="adm-muted">Pool</span>
          <b>{money(totals.pool)}</b>
        </div>
      </div>

      <table className="adm-table">
        <thead>
          <tr>
            <th>Group</th>
            <th>Revenue</th>
            <th>Reads</th>
            <th>Peekers</th>
            <th>Boost</th>
            <th>Pool</th>
            <th>Units (eligible)</th>
            <th>Eligible now</th>
          </tr>
        </thead>
        <tbody>
          {data.groups.length === 0 ? (
            <tr>
              <td colSpan={8} className="adm-muted">
                No peeks this month yet.
              </td>
            </tr>
          ) : null}
          {data.groups.map((g) => (
            <tr key={g.group_id}>
              <td>
                <strong>{g.label}</strong>
              </td>
              <td className="adm-mono">{money(g.gross_cents)}</td>
              <td className="adm-mono">
                {g.reads}
                {g.eavesdrop_reads ? (
                  <span className="adm-muted adm-small"> ({g.eavesdrop_reads} eavesdrop)</span>
                ) : null}
              </td>
              <td className="adm-mono">{g.peekers}</td>
              <td className="adm-mono">{g.boost_cents ? money(g.boost_cents) : '—'}</td>
              <td className="adm-mono">{money(g.pool_cents)}</td>
              <td className="adm-mono">
                {g.units} ({g.eligible_units})
              </td>
              <td className="adm-mono">{g.eligible_members}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {!data.closed ? (
        <div className="adm-card" style={{ marginTop: 16 }}>
          <h2>Boost this month</h2>
          <form action={peekPoolBoost} className="adm-row">
            <Back to={here} />
            <input type="hidden" name="month" value={data.month} />
            <label className="adm-stack">
              <span className="adm-muted adm-small">Group</span>
              <select className="adm-select" name="group" defaultValue="">
                <option value="">Whole month (split by reads)</option>
                {data.all_groups.map((g) => (
                  <option key={g.group_id} value={g.group_id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-stack">
              <span className="adm-muted adm-small">Amount ($)</span>
              <input
                className="adm-input"
                name="amount"
                type="number"
                min={1}
                max={10000}
                step={1}
                required
                style={{ width: 100 }}
              />
            </label>
            <input className="adm-input" name="note" placeholder="Note (shown to no one)" style={{ flex: 1 }} />
            <button className="adm-btn adm-primary" style={{ alignSelf: 'flex-end' }}>
              Add boost
            </button>
          </form>
          {data.boosts.length ? (
            <ul className="adm-small" style={{ marginTop: 10 }}>
              {data.boosts.map((b) => (
                <li key={b.id}>
                  <span className="adm-mono">{money(b.amount_cents)}</span> · {b.label}
                  {b.note ? ` · ${b.note}` : ''} · {ago(b.created_at)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {!data.closed && !current ? (
        <div className="adm-card adm-between">
          <div>
            <strong>Close {monthLabel(data.month)}</strong>
            <div className="adm-muted adm-small">
              Writes earnings for eligible members. Runs by itself at 00:10 UTC on the 1st; only
              close by hand if that run was skipped.
            </div>
          </div>
          <form action={peekPoolClose}>
            <Back to={here} />
            <input type="hidden" name="month" value={data.month} />
            <button className="adm-btn adm-small">Close month</button>
          </form>
        </div>
      ) : null}

      <h2 style={{ marginTop: 28 }}>Closed months</h2>
      {data.months.length === 0 ? <p className="adm-muted">None yet.</p> : null}
      {data.months.length ? (
        <table className="adm-table">
          <thead>
            <tr>
              <th>Month</th>
              <th>Share</th>
              <th>Pool</th>
              <th>Earned by eligible</th>
              <th>Closed</th>
            </tr>
          </thead>
          <tbody>
            {data.months.map((m) => (
              <tr key={m.month}>
                <td>
                  <Link href={`/admin/peek-pool?month=${m.month.slice(0, 10)}`}>{monthLabel(m.month)}</Link>
                </td>
                <td className="adm-mono">{m.pct}%</td>
                <td className="adm-mono">{money(m.pool_cents)}</td>
                <td className="adm-mono">{money(m.earned_cents)}</td>
                <td className="adm-small">{ago(m.closed_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <h2 style={{ marginTop: 28 }}>In Monday&apos;s payout run</h2>
      {due.length === 0 ? (
        <p className="adm-muted">No Peek Pool earnings over the $25 minimum with a ready Stripe account.</p>
      ) : null}
      {due.map((d) => (
        <div key={d.user_id} className="adm-card adm-between">
          <div>
            <Link href={`/admin/users?q=${d.user_id}`} className="adm-mono">
              {d.user_id.slice(0, 8)}
            </Link>{' '}
            <span className="adm-mono">{money(d.amount_cents)}</span>
            <div className="adm-muted adm-small">
              {d.earning_ids.length} Peek Pool earning{d.earning_ids.length === 1 ? '' : 's'}
              {d.claim_ids.length ? ` + ${d.claim_ids.length} bounty claim${d.claim_ids.length === 1 ? '' : 's'}` : ''}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}
