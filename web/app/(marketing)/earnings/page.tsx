import type { Metadata } from 'next';

import { payoutAccount, type PayoutAccountRow } from '@/lib/payouts';
import { PAYOUT_COUNTRIES, stripeKey } from '@/lib/stripe';
import { serverSupabase } from '@/lib/supabaseServer';

import { signOut } from './actions';
import './earnings.css';
import { SignIn } from './SignIn';

export const metadata: Metadata = {
  title: 'Earnings · htg.chat',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

type Earnings = {
  payable_cents: number;
  pending_cents: number;
  paid_cents: number;
  min_payout_cents: number;
  next_payout: string;
  payouts_ready: boolean;
  history: {
    id: string;
    source?: 'bounty' | 'peek_pool';
    group_label?: string | null;
    name: string;
    label: string;
    status: 'reserved' | 'qualified' | 'payable' | 'paid' | 'void';
    amount_cents: number;
    at: string;
    void_reason: string | null;
  }[];
};

const STATUS: Record<Earnings['history'][number]['status'], string> = {
  reserved: 'Reserved · answering',
  qualified: 'Qualified · pays after renewal',
  payable: 'Payable',
  paid: 'Paid',
  void: 'Void',
};

const ERRORS: Record<string, string> = {
  country: 'Pick the country your bank account is in.',
  onboarding: 'Stripe couldn’t start payout setup. Try again in a minute.',
};

const usd = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export default async function EarningsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; payouts?: string }>;
}) {
  const sp = await searchParams;
  const db = await serverSupabase();
  const { data: auth } = await db.auth.getUser();

  if (!auth.user) {
    return (
      <>
        <h1>Your earnings</h1>
        <p className="lede">
          Sign in with the email you use on htg.chat to see what your bounties and Peek Pool have
          earned and to set up payouts.
        </p>
        <SignIn />
      </>
    );
  }

  const { data, error } = await db.rpc('my_earnings');
  const e = data as Earnings | null;
  let account: PayoutAccountRow | null = null;
  try {
    account = await payoutAccount(auth.user.id);
  } catch {
    account = null;
  }

  return (
    <>
      <div className="earn-head">
        <h1>Your earnings</h1>
        <form action={signOut}>
          <button className="earn-link">Sign out</button>
        </form>
      </div>
      <p className="lede">
        Read-only. Bounties and Peek Pool earnings pay out to your bank through Stripe every Monday
        once you have{' '}
        {usd(e?.min_payout_cents ?? 2500)} or more payable.
      </p>

      {sp.error ? <p className="earn-flash">{ERRORS[sp.error] ?? sp.error}</p> : null}
      {sp.payouts === 'updated' ? (
        <p className="earn-note">Thanks. Stripe may take a few minutes to confirm your details.</p>
      ) : null}

      {error || !e ? (
        <p className="earn-flash">Couldn’t load your earnings. Refresh to try again.</p>
      ) : (
        <>
          <div className="earn-grid">
            <div className="earn-stat earn-hero">
              <span className="label">Payable</span>
              <b>{usd(e.payable_cents)}</b>
              <span className="small">Next payout {day(e.next_payout)}</span>
            </div>
            <div className="earn-stat">
              <span className="label">Pending</span>
              <b>{usd(e.pending_cents)}</b>
            </div>
            <div className="earn-stat">
              <span className="label">Paid</span>
              <b>{usd(e.paid_cents)}</b>
            </div>
          </div>

          <section className="card earn-payouts">
            <p className="label">Payouts</p>
            {!stripeKey() ? (
              <p className="small muted">
                Payout setup isn’t open yet. Your earnings are safe here.
              </p>
            ) : e.payouts_ready ? (
              <>
                <p className="small">Payouts are set up. Money goes to your bank on Mondays.</p>
                <form action="/api/payouts/onboard" method="post">
                  <button className="btn surface">Update payout details</button>
                </form>
              </>
            ) : account ? (
              <>
                <p className="small">Stripe still needs a few details before we can pay you.</p>
                <form action="/api/payouts/onboard" method="post">
                  <button className="btn earn-cta">Finish payout setup</button>
                </form>
              </>
            ) : (
              <form action="/api/payouts/onboard" method="post" className="earn-setup">
                <p className="small">
                  Payouts run through Stripe. Pick where your bank account is; Stripe asks for the
                  rest.
                </p>
                <select className="earn-input" name="country" required defaultValue="">
                  <option value="" disabled>
                    Bank country
                  </option>
                  {PAYOUT_COUNTRIES.map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
                <button className="btn earn-cta">Set up payouts</button>
                <p className="small muted">
                  Country not listed? Stripe can’t pay out there yet. Reply to Jaryd’s DM in the
                  app.
                </p>
              </form>
            )}
          </section>

          <p className="label earn-history-label">History</p>
          {e.history.length === 0 ? (
            <p className="small muted">
              Nothing yet. Accept a bounty in the app and send founders your link.
            </p>
          ) : (
            <ul className="earn-history">
              {e.history.map((h) => (
                <li key={h.id} className={h.status === 'void' ? 'void' : undefined}>
                  <div>
                    <strong>{h.name}</strong>{' '}
                    <span className="muted">
                      · {h.source === 'peek_pool' && h.group_label ? `${h.group_label} · ` : ''}
                      {h.label}
                    </span>
                    <div className="small muted">
                      {h.source === 'peek_pool' ? 'Peek Pool · ' : ''}
                      {STATUS[h.status]} · {day(h.at)}
                    </div>
                  </div>
                  <span className={`mono earn-amount ${h.status}`}>{usd(h.amount_cents)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
