import { adminRpc } from '@/lib/supabaseServer';

import { banUser, removeFromGroup, reverifyRevenue, unbanUser } from '../actions';
import { ago, Back, bandLabel, Flash, money, PersonLine, type Person } from '../ui';

type User = NonNullable<Person> & {
  created_at: string;
  onboarded_at: string | null;
  last_active_at: string | null;
  product: { name: string; category: string; url: string } | null;
  revenue: { provider: string; status: string; band_id: string | null; mrr_cents: number | null; verified_at: string | null; grace_until: string | null; error: string | null } | null;
  groups: { group_id: string; label: string; is_primary: boolean; left_at: string | null; left_reason: string | null }[];
};

export default async function Users({ searchParams }: { searchParams: Promise<{ q?: string; error?: string }> }) {
  const sp = await searchParams;
  const q = sp.q ?? '';
  const users = await adminRpc<User[]>('admin_users', { p_query: q || null });
  const here = `/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`;

  return (
    <>
      <h1>Users</h1>
      <form className="adm-row" style={{ marginBottom: 14 }}>
        <input className="adm-input" name="q" defaultValue={q} placeholder="Name, email, product or user id" style={{ flex: 1 }} />
        <button className="adm-btn">Search</button>
      </form>
      <Flash error={sp.error} />
      {users.length === 0 ? <p className="adm-muted">No one matches.</p> : null}
      {users.map((u) => (
        <div key={u.id} className="adm-card">
          <div className="adm-between">
            <PersonLine person={u} />
            <span className="adm-muted">
              joined {ago(u.created_at)} · active {ago(u.last_active_at)}
            </span>
          </div>
          <div className="adm-stack" style={{ marginTop: 8 }}>
            <div>
              <span className="adm-muted">Product: </span>
              {u.product ? (
                <>
                  {u.product.name} <span className="adm-muted">· {u.product.category} · {u.product.url}</span>
                </>
              ) : (
                <span className="adm-muted">none</span>
              )}
            </div>
            <div>
              <span className="adm-muted">Revenue: </span>
              {u.revenue ? (
                <>
                  {u.revenue.provider} · <span className={`adm-pill ${u.revenue.status === 'verified' ? 'green' : 'yellow'}`}>{u.revenue.status}</span> ·{' '}
                  {bandLabel(u.revenue.band_id)} · {money(u.revenue.mrr_cents)} MRR · verified {ago(u.revenue.verified_at)}
                  {u.revenue.grace_until ? <span className="adm-muted"> · grace until {new Date(u.revenue.grace_until).toLocaleDateString()}</span> : null}
                  {u.revenue.error ? <span className="adm-muted"> · {u.revenue.error}</span> : null}
                </>
              ) : (
                <span className="adm-muted">not connected</span>
              )}
            </div>
            <div className="adm-stack">
              <span className="adm-muted">Groups:</span>
              {u.groups.length === 0 ? <span className="adm-muted">none</span> : null}
              {u.groups.map((g) => (
                <div key={g.group_id} className="adm-row">
                  <span>{g.label}</span>
                  {g.is_primary ? <span className="adm-pill">primary</span> : null}
                  {g.left_at ? <span className="adm-pill">{g.left_reason}</span> : null}
                  {!g.left_at ? (
                    <form action={removeFromGroup}>
                      <Back to={here} />
                      <input type="hidden" name="user" value={u.id} />
                      <input type="hidden" name="group" value={g.group_id} />
                      <button className="adm-btn adm-small adm-danger">Remove</button>
                    </form>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          {!u.is_official ? (
            <form className="adm-row" style={{ marginTop: 10 }}>
              <Back to={here} />
              <input type="hidden" name="user" value={u.id} />
              <input className="adm-input" name="note" placeholder="Note (optional)" style={{ flex: 1 }} />
              {u.revenue?.status === 'verified' ? (
                <button className="adm-btn" formAction={reverifyRevenue}>
                  Ask to re-verify revenue
                </button>
              ) : null}
              {u.banned_at ? (
                <button className="adm-btn" formAction={unbanUser}>
                  Unban
                </button>
              ) : (
                <button className="adm-btn adm-danger" formAction={banUser}>
                  Ban
                </button>
              )}
            </form>
          ) : null}
        </div>
      ))}
    </>
  );
}
