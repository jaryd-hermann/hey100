import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { cronAuthorized, embedNew, markHot, tagNew } from '@/lib/tldrPipeline';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Every 3h: tag and embed new answers so Week, themes and Ask stay fresh between nightly runs. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const db = serviceClient();
  const steps = [await tagNew(db, 3), await embedNew(db, 3), await markHot(db)];
  return NextResponse.json({ steps });
}
