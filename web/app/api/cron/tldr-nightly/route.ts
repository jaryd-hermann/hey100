import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { cronAuthorized, embedNew, markHot, summarise, tagNew } from '@/lib/tldrPipeline';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** 01:00 UTC (plan §8.2): tag, embed, summarise this week's insights, mark hot themes. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const db = serviceClient();
  const steps = [await tagNew(db), await embedNew(db), await summarise(db), await markHot(db)];
  return NextResponse.json({ steps });
}
