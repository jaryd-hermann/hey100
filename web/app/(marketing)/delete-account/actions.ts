'use server';

import { redirect } from 'next/navigation';

import { supabaseAnonKey, supabaseUrl } from '@/lib/env';
import { serverSupabase } from '@/lib/supabaseServer';

export async function signOut() {
  const db = await serverSupabase();
  await db.auth.signOut();
  redirect('/delete-account');
}

/** Same scrub as the in-app flow (storage + auth user). Play requires a web path. */
export async function deleteMyAccount() {
  const db = await serverSupabase();
  const {
    data: { session },
  } = await db.auth.getSession();
  if (!session) redirect('/delete-account');

  const res = await fetch(`${supabaseUrl()}/functions/v1/delete-account`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: supabaseAnonKey(),
    },
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    redirect(`/delete-account?error=${encodeURIComponent(body?.error ?? 'delete_failed')}`);
  }

  await db.auth.signOut().catch(() => undefined);
  redirect('/delete-account?deleted=1');
}
