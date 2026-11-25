import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { supabaseAnonKey, supabaseUrl } from './env';

/** Supabase as the signed-in visitor, so RLS and `auth.uid()` apply. */
export async function serverSupabase() {
  const store = await cookies();
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server components can't write cookies; middleware refreshes the session.
        }
      },
    },
  });
}

export type AdminSession = { userId: string; name: string | null; isOfficial: boolean };

/** Null when signed out or not an admin. The RPCs check is_admin again. */
export const adminSession = cache(async (): Promise<{ session: AdminSession | null; signedIn: boolean }> => {
  const db = await serverSupabase();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return { session: null, signedIn: false };
  const { data } = await db.rpc('me');
  const profile = (data as { profile?: { is_admin?: boolean; is_official?: boolean; name?: string } } | null)?.profile;
  if (!profile?.is_admin) return { session: null, signedIn: true };
  return { session: { userId: auth.user.id, name: profile.name ?? null, isOfficial: !!profile.is_official }, signedIn: true };
});

/**
 * Calls an admin RPC and throws its error code. Pages render even when the
 * layout shows the sign-in form instead, so non-admins stop at notFound().
 */
export async function adminRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!(await adminSession()).session) notFound();
  const db = await serverSupabase();
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
