import type { Metadata } from 'next';

import { serverSupabase } from '@/lib/supabaseServer';

import '../earnings/earnings.css';
import { deleteMyAccount, signOut } from './actions';
import { SignIn } from './SignIn';

export const metadata: Metadata = {
  title: 'Delete account · htg.chat',
  description: 'Delete your htg.chat account and all associated data.',
  robots: { index: true, follow: false },
};
export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  delete_failed: 'Couldn’t delete your account. Try again, or email hello@htg.chat.',
};

/**
 * Play Console requires a web path to request account deletion (not only in-app).
 * Same scrub as Settings → Delete account.
 */
export default async function DeleteAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const db = await serverSupabase();
  const { data: auth } = await db.auth.getUser();

  if (sp.deleted === '1') {
    return (
      <>
        <h1>Account deleted</h1>
        <p className="lede">
          Your htg.chat account and the data tied to it are gone. If you had a subscription, cancel
          it in the App Store or Google Play so it doesn’t renew.
        </p>
      </>
    );
  }

  if (!auth.user) {
    return (
      <>
        <h1>Delete your account</h1>
        <p className="lede">
          Sign in with the email you use on htg.chat. Deleting removes your profile, product,
          revenue connection, group memberships, answers, messages and media. This cannot be undone.
        </p>
        <p className="muted small" style={{ marginBottom: 14 }}>
          You can also delete from the app: Settings → Delete account. Or email{' '}
          <a href="mailto:hello@htg.chat?subject=Delete%20my%20htg.chat%20account">hello@htg.chat</a>{' '}
          from your account email and we’ll process the request.
        </p>
        <SignIn />
      </>
    );
  }

  return (
    <>
      <div className="earn-head">
        <h1>Delete your account</h1>
        <form action={signOut}>
          <button className="earn-link">Sign out</button>
        </form>
      </div>
      <p className="lede">
        Signed in as {auth.user.email}. This permanently removes your profile, product, revenue
        connection, group memberships, and everything you posted.
      </p>
      {sp.error ? <p className="earn-flash">{ERRORS[sp.error] ?? sp.error}</p> : null}
      <section className="card earn-payouts">
        <p className="small">
          A store subscription is not cancelled automatically. Cancel it in the App Store or Google
          Play after you delete.
        </p>
        <form action={deleteMyAccount}>
          <button className="btn earn-cta" style={{ background: '#ff6b61', color: '#0e100f' }}>
            Delete my account permanently
          </button>
        </form>
      </section>
    </>
  );
}
