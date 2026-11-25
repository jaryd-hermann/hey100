'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { supabaseAnonKey, supabaseUrl } from '@/lib/env';

export function SignIn() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const db = () => createBrowserClient(supabaseUrl(), supabaseAnonKey());

  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const { error } = await db().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setMessage(error.message);
    else router.refresh();
  };

  const withLink = async () => {
    if (!email.trim()) return setMessage('Enter your email first.');
    setBusy(true);
    const { error } = await db().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/admin/auth/callback` },
    });
    setBusy(false);
    setMessage(error ? error.message : 'Check your email for a sign-in link.');
  };

  const withGoogle = async () => {
    await db().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/admin/auth/callback` },
    });
  };

  return (
    <form className="adm-card adm-signin" onSubmit={withPassword}>
      <h1>htg.chat admin</h1>
      <p className="adm-muted">Sign in with your htg.chat account. Only admins get past this page.</p>
      <input className="adm-input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <input className="adm-input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      <button className="adm-btn adm-primary" disabled={busy}>
        Sign in
      </button>
      <div className="adm-row">
        <button type="button" className="adm-btn" onClick={() => void withLink()} disabled={busy}>
          Email me a link
        </button>
        <button type="button" className="adm-btn" onClick={() => void withGoogle()} disabled={busy}>
          Continue with Google
        </button>
      </div>
      {message ? <p className="adm-muted">{message}</p> : null}
    </form>
  );
}
