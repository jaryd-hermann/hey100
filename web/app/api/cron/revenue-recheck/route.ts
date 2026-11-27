import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { cronAuthorized } from '@/lib/tldrPipeline';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Daily (plan §6.5): the revenue-recheck edge function re-reads connections a month old. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { data, error } = await serviceClient().functions.invoke('revenue-recheck', {
    method: 'POST',
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
