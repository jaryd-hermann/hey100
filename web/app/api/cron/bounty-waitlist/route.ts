import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { cronAuthorized } from '@/lib/tldrPipeline';
import { db as waitlistDb } from '@/lib/waitlist';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Queued = { claim_id: string; email: string | null; redeemed_at: string | null };

/**
 * Hourly (D48): an invited founder who was already on the Neon waitlist before using the code
 * would likely have come anyway, so their claim goes to admin review.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  let sql: ReturnType<typeof waitlistDb>;
  try {
    sql = waitlistDb();
  } catch {
    return NextResponse.json({ error: 'waitlist_unconfigured' }, { status: 503 });
  }

  const db = serviceClient();
  const { data, error } = await db.rpc('admin_bounty_waitlist_queue');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let checked = 0;
  let flagged = 0;
  const failures: string[] = [];
  for (const q of (data ?? []) as Queued[]) {
    try {
      let since: string | null = null;
      let hit = false;
      if (q.email) {
        // created_at may not exist on older tables; to_jsonb keeps the query valid either way.
        const [row] = await sql`
          SELECT to_jsonb(w) ->> 'created_at' AS created_at, applied_at
          FROM waitlist w WHERE lower(email) = lower(${q.email}) LIMIT 1
        `;
        if (row) {
          const joined = row.created_at ?? row.applied_at ?? null;
          since = joined ? new Date(joined).toISOString() : null;
          hit = !since || !q.redeemed_at || new Date(since) < new Date(q.redeemed_at);
        }
      }
      const { error: e } = await db.rpc('admin_bounty_waitlist_result', {
        p_claim: q.claim_id,
        p_on_waitlist: hit,
        // The reason text is built from p_since, so a hit always needs a date.
        p_since: hit ? (since ?? q.redeemed_at ?? new Date().toISOString()) : null,
      });
      if (e) throw new Error(e.message);
      checked++;
      if (hit) flagged++;
    } catch (e) {
      failures.push(`${q.claim_id}: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  return NextResponse.json({ checked, flagged, failures });
}
