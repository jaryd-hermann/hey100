'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useState } from 'react';

import { supabaseAnonKey, supabaseUrl } from '@/lib/env';

/** Magic link for existing htg.chat accounts only; sign-up stays in the app. */
export function SignIn() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return setMessage('Enter your email first.');
    setBusy(true);
    const { error } = await createBrowserClient(
      supabaseUrl(),
      supabaseAnonKey(),
    ).auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${window.location.origin}/earnings/auth/callback`,
      },
    });
    setBusy(false);
    setMessage(
      error
        ? 'We couldn’t send a link to that email. Use the one you signed up to htg.chat with.'
        : 'Check your email for a sign-in link.',
    );
  };

  return (
    <form className="card earn-signin" onSubmit={send}>
      <input
        className="earn-input"
        type="email"
        placeholder="you@company.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
      />
      <button className="btn earn-cta" disabled={busy}>
        Email me a sign-in link
      </button>
      {message ? <p className="muted small">{message}</p> : null}
    </form>
  );
}
