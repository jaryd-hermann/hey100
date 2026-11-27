import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { cronAuthorized } from '@/lib/tldrPipeline';

export const dynamic = 'force-dynamic';

/** 09:00 UTC (plan §6.6): propose category splits; applied by an admin unless auto_apply_splits. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { data, error } = await serviceClient().rpc('admin_run_splits');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ proposed: data });
}
