'use server';

import { redirect } from 'next/navigation';

import { serverSupabase } from '@/lib/supabaseServer';

export async function signOut() {
  const db = await serverSupabase();
  await db.auth.signOut();
  redirect('/earnings');
}
