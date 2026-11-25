import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

import { env } from './push.ts';

/** The signed-in user behind a request's bearer token, or null. */
export async function userIdFrom(req: Request): Promise<string | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;

  const client = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(jwt);
  if (error || !data.user) return null;
  return data.user.id;
}
