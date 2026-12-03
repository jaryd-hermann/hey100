import Link from 'next/link';

import { serviceClient } from '@/lib/questionAgent';
import { stripeKey } from '@/lib/stripe';
import { adminRpc } from '@/lib/supabaseServer';

import { bountyClaim, recordManualPayout, upsertBounty } from '../actions';
import { ago, Back, bandLabel, Flash, money } from '../ui';

type Author = { id: string; name: string | null; product_name: string | null } | null;

type Bounty = {
  id: string;
  band_id: string;
  label: string;
  category: string | null;
  reward_cents: number;
  slots: number;
  slots_taken: number;
  ends_at: string;
  status: 'draft' | 'live' | 'closed';
  created_at: string;
  hunters: number;
};

type Claim = {
  id: string;
  label: string;
  inviter: Author;
  invitee: Author;
  invitee_email: string | null;
  status: 'reserved' | 'qualified' | 'payable' | 'paid' | 'void';
  plan: string;
  amount_cents: number;
  answers: number;
  reserved_at: string;
  answer_deadline: string;
  renewed_at: string | null;
  paid_at: string | null;
  void_reason: string | null;
  review: boolean;
  review_reasons: string[];
  payouts_ready: boolean;
};

type Data = {
  budget_cents: number | null;
  budget_left_cents: number;
  enabled: boolean;
  bounties: Bounty[];
  claims: Claim[];
};

const BANDS = ['b1_5k', 'b5_10k', 'b10_25k', 'b25_50k', 'b50k_plus'];
const CATEGORIES = [
  'saas',
  'mobile',
  'ai',
  'devtools',
  'ecom',
  'marketplace',
  'fintech',
  'health',
  'edtech',
  'creator',
  'productivity',
  'newsletter',
  'community',
  'agency',
  'games',
  'hardware',
];
const TABS = [
  ['review', 'Needs review'],
  ['open', 'Open'],
  ['all', 'All'],
] as const;

const STATUS_PILL: Record<Claim['status'], string> = {
  reserved: '',
  qualified: 'yellow',
  payable: 'green',
  paid: 'green',
  void: 'red',
};

const who = (a: Author) => (a ? (a.name ?? 'No name') : 'Deleted account');

/** Payout runs that will pick this earner up on Monday (service role read, admin already checked). */
async function autoRun(): Promise<Set<string>> {
  try {
    const { data } = await serviceClient().rpc('admin_bounty_payouts_due');
    return new Set(((data ?? []) as { user_id: string }[]).map((d) => d.user_id));
  } catch {
    return new Set();
  }
}

export default async function BountiesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; edit?: string; claims?: string }>;
}) {
  const sp = await searchParams;
  const data = await adminRpc<Data>('admin_bounties');
  const auto = await autoRun();
  const tab = TABS.some(([k]) => k === sp.claims) ? sp.claims : 'review';
  const editing = data.bounties.find((b) => b.id === sp.edit) ?? null;
  const here = `/admin/bounties${sp.claims ? `?claims=${sp.claims}` : ''}`;

  const claims = data.claims.filter((c) =>
    tab === 'review'
      ? c.review && c.status !== 'void' && c.status !== 'paid'
      : tab === 'open'
        ? c.status !== 'void' && c.status !== 'paid'
        : true,
  );

  const due = new Map<string, { inviter: Author; ready: boolean; ids: string[]; total: number }>();
  for (const c of data.claims) {
    if (c.status !== 'payable' || c.review || !c.inviter) continue;
    const row = due.get(c.inviter.id) ?? {
      inviter: c.inviter,
      ready: c.payouts_ready,
      ids: [],
      total: 0,
    };
    row.ids.push(c.id);
    row.total += c.amount_cents;
    due.set(c.inviter.id, row);
  }

  return (
    <>
      <h1>Bounties</h1>
      <Flash error={sp.error} />

      <div className="adm-grid">
        <div className={`adm-stat${data.enabled ? '' : ' alert'}`}>
          <span className="adm-muted">Engine</span>
          <b>{data.enabled ? 'on' : 'paused'}</b>
        </div>
        <div className="adm-stat">
          <span className="adm-muted">Budget left this month</span>
          <b>{money(data.budget_left_cents)}</b>
          <span className="adm-muted adm-small">of {money(data.budget_cents)}</span>
        </div>
        <div className={`adm-stat${process.env.BOUNTY_PAYOUTS_ENABLED === 'true' ? '' : ' alert'}`}>
          <span className="adm-muted">Monday Stripe payouts</span>
          <b>{process.env.BOUNTY_PAYOUTS_ENABLED === 'true' ? 'on' : 'off'}</b>
          {!stripeKey() ? (
            <span className="adm-muted adm-small">STRIPE_SECRET_KEY missing</span>
          ) : null}
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-between">
          <h2>{editing ? `Edit ${editing.label}` : 'New bounty'}</h2>
          {editing ? <Link href="/admin/bounties">Cancel</Link> : null}
        </div>
        <form action={upsertBounty} className="adm-row" key={editing?.id ?? 'new'}>
          <Back to="/admin/bounties" />
          {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
          <label className="adm-stack">
            <span className="adm-muted adm-small">Band</span>
            <select className="adm-select" name="band" defaultValue={editing?.band_id ?? 'b1_5k'}>
              {BANDS.map((b) => (
                <option key={b} value={b}>
                  {bandLabel(b)}
                </option>
              ))}
            </select>
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Category</span>
            <select className="adm-select" name="category" defaultValue={editing?.category ?? ''}>
              <option value="">Any</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Reward ($)</span>
            <input
              className="adm-input"
              name="reward"
              type="number"
              min={5}
              max={5000}
              step={1}
              required
              defaultValue={editing ? editing.reward_cents / 100 : 100}
              style={{ width: 100 }}
            />
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Slots</span>
            <input
              className="adm-input"
              name="slots"
              type="number"
              min={1}
              max={500}
              required
              defaultValue={editing?.slots ?? 5}
              style={{ width: 80 }}
            />
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Ends</span>
            <input
              className="adm-input"
              name="ends"
              type="date"
              required
              defaultValue={editing?.ends_at.slice(0, 10)}
            />
          </label>
          <label className="adm-stack">
            <span className="adm-muted adm-small">Status</span>
            <select className="adm-select" name="status" defaultValue={editing?.status ?? 'draft'}>
              <option value="draft">draft</option>
              <option value="live">live</option>
              <option value="closed">closed</option>
            </select>
          </label>
          <button className="adm-btn adm-primary" style={{ alignSelf: 'flex-end' }}>
            {editing ? 'Save' : 'Create'}
          </button>
        </form>
      </div>

      <table className="adm-table">
        <thead>
          <tr>
            <th>Bounty</th>
            <th>Reward</th>
            <th>Slots taken</th>
            <th>Hunters</th>
            <th>Ends</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.bounties.map((b) => (
            <tr key={b.id} style={b.status !== 'live' ? { opacity: 0.6 } : undefined}>
              <td>
                <strong>{b.label}</strong>
                <div className="adm-muted adm-small">created {ago(b.created_at)}</div>
              </td>
              <td className="adm-mono">{money(b.reward_cents)}</td>
              <td className="adm-mono">
                {b.slots_taken} / {b.slots}
              </td>
              <td className="adm-mono">{b.hunters}</td>
              <td className="adm-small">{b.ends_at.slice(0, 10)}</td>
              <td>
                <span className={`adm-pill ${b.status === 'live' ? 'green' : ''}`}>{b.status}</span>
              </td>
              <td>
                <Link className="adm-btn adm-small" href={`/admin/bounties?edit=${b.id}`}>
                  Edit
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 style={{ marginTop: 28 }}>Payouts due</h2>
      {due.size === 0 ? <p className="adm-muted">Nothing payable right now.</p> : null}
      {[...due.entries()].map(([userId, d]) => (
        <div key={userId} className="adm-card adm-between">
          <div>
            <strong>{who(d.inviter)}</strong> <span className="adm-mono">{money(d.total)}</span>
            <div className="adm-muted adm-small">
              {d.ids.length} claim{d.ids.length === 1 ? '' : 's'} ·{' '}
              {auto.has(userId)
                ? 'Stripe sends this on Monday'
                : d.ready
                  ? 'Stripe ready, under the minimum'
                  : 'No ready Stripe account'}
            </div>
          </div>
          <form action={recordManualPayout} className="adm-row">
            <Back to={here} />
            <input type="hidden" name="user" value={userId} />
            <input type="hidden" name="claims" value={d.ids.join(',')} />
            <input type="hidden" name="amount" value={d.total} />
            <input
              className="adm-input"
              name="reference"
              placeholder="Reference (PayPal id, note)"
            />
            <button className="adm-btn adm-small">Record manual payout</button>
          </form>
        </div>
      ))}

      <h2 style={{ marginTop: 28 }}>Claims</h2>
      <div className="adm-tabs">
        {TABS.map(([k, label]) => (
          <Link key={k} href={`/admin/bounties?claims=${k}`} className={tab === k ? 'on' : ''}>
            {label}
          </Link>
        ))}
      </div>
      {claims.length === 0 ? <p className="adm-muted">No claims here.</p> : null}
      {claims.map((c) => (
        <div key={c.id} className="adm-card">
          <div className="adm-between">
            <div>
              <strong>{who(c.inviter)}</strong> <span className="adm-muted">brought in</span>{' '}
              <strong>{who(c.invitee)}</strong>{' '}
              <span className="adm-muted adm-small">{c.invitee_email}</span>
              <div className="adm-row adm-small" style={{ marginTop: 4 }}>
                <span className="adm-pill">{c.label}</span>
                <span className="adm-pill">{c.plan}</span>
                <span className={`adm-pill ${STATUS_PILL[c.status]}`}>{c.status}</span>
                <span className="adm-mono">{money(c.amount_cents)}</span>
                <span className="adm-muted">
                  {c.answers} answers · reserved {ago(c.reserved_at)}
                  {c.status === 'reserved'
                    ? ` · window ends ${c.answer_deadline.slice(0, 10)}`
                    : ''}
                  {c.renewed_at ? ` · renewed ${ago(c.renewed_at)}` : ''}
                  {c.paid_at ? ` · paid ${ago(c.paid_at)}` : ''}
                  {c.void_reason ? ` · void: ${c.void_reason}` : ''}
                </span>
                {c.payouts_ready ? <span className="adm-pill green">payouts ready</span> : null}
              </div>
              {c.review ? (
                <div className="adm-row adm-small" style={{ marginTop: 6 }}>
                  <span className="adm-pill yellow">review</span>
                  {c.review_reasons.map((r, i) => (
                    <span key={i} className="adm-muted">
                      {r}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          {c.status !== 'void' && c.status !== 'paid' ? (
            <form action={bountyClaim} className="adm-row" style={{ marginTop: 10 }}>
              <Back to={here} />
              <input type="hidden" name="claim" value={c.id} />
              <input className="adm-input" name="note" placeholder="Note" style={{ flex: 1 }} />
              {c.review ? (
                <button className="adm-btn adm-small" name="action" value="approve">
                  Approve
                </button>
              ) : (
                <button className="adm-btn adm-small" name="action" value="flag">
                  Flag
                </button>
              )}
              {!c.renewed_at ? (
                <button className="adm-btn adm-small" name="action" value="mark_renewed">
                  Mark renewed
                </button>
              ) : null}
              <button className="adm-btn adm-small adm-danger" name="action" value="void">
                Void
              </button>
            </form>
          ) : null}
        </div>
      ))}
    </>
  );
}
