import type { Metadata } from 'next';
import Link from 'next/link';

import { adminSession } from '@/lib/supabaseServer';

import { signOut } from './actions';
import './admin.css';
import { SignIn } from './SignIn';

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const NAV = [
  ['/admin', 'Home'],
  ['/admin/reports', 'Reports'],
  ['/admin/blocks', 'Blocks'],
  ['/admin/signups', 'Sign-ups'],
  ['/admin/users', 'Users'],
  ['/admin/questions', 'Questions'],
  ['/admin/groups', 'Groups'],
  ['/admin/bounties', 'Bounties'],
  ['/admin/peek-pool', 'Peek Pool'],
  ['/admin/inbox', 'Inbox'],
  ['/admin/log', 'Log'],
] as const;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { session, signedIn } = await adminSession();

  if (!session) {
    return (
      <main className="adm">
        {signedIn ? (
          <div className="adm-card adm-signin">
            <h1>Not an admin</h1>
            <p className="adm-muted">This account doesn&rsquo;t have admin access.</p>
            <form action={signOut}>
              <button className="adm-btn">Sign out</button>
            </form>
          </div>
        ) : (
          <SignIn />
        )}
      </main>
    );
  }

  return (
    <main className="adm">
      <nav className="adm-nav">
        <strong className="adm-brand">htg.chat admin</strong>
        {NAV.map(([href, label]) => (
          <Link key={href} href={href}>
            {label}
          </Link>
        ))}
        <form action={signOut} className="adm-nav-end">
          <span className="adm-muted">{session.name ?? 'Admin'}</span>
          <button className="adm-btn adm-small">Sign out</button>
        </form>
      </nav>
      {children}
    </main>
  );
}
