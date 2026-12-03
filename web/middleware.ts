import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

import { supabaseAnonKey, supabaseUrl } from './lib/env';

/** Refreshes the Supabase session cookie for the admin and earnings pages. */
async function refreshSession(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const db = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of list) res.cookies.set(name, value, options);
      },
    },
  });
  await db.auth.getUser();
  return res;
}

/** Serve the static marketing and legal pages. Invite routes stay in the App Router. */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/earnings') ||
    pathname.startsWith('/api/payouts')
  ) {
    return refreshSession(req);
  }
  if (pathname === '/' || pathname.startsWith('/w/')) {
    return NextResponse.rewrite(new URL('/landing.html', req.url));
  }
  if (pathname === '/privacy' || pathname === '/terms') {
    return NextResponse.rewrite(new URL(`${pathname}.html`, req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/w/:code*',
    '/privacy',
    '/terms',
    '/admin/:path*',
    '/earnings/:path*',
    '/api/payouts/:path*',
  ],
};
