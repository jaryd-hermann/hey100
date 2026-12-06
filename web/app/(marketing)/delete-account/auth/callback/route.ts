import { NextResponse } from 'next/server';

import { serverSupabase } from '@/lib/supabaseServer';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  if (code) {
    const db = await serverSupabase();
    await db.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(new URL('/delete-account', url.origin));
}
