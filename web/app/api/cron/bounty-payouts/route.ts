import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { payoutKey, stripe, stripeKey, stripeUnavailable } from '@/lib/stripe';
import { cronAuthorized } from '@/lib/tldrPipeline';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Due = {
  user_id: string;
  stripe_account_id: string;
  amount_cents: number;
  claim_ids: string[];
  earning_ids: string[];
};
type Transfer = { id: string };

/**
 * Weekly on Monday (D48): one Stripe transfer per earner with payable bounty claims and Peek Pool
 * earnings (D53) at or over the minimum. Off unless BOUNTY_PAYOUTS_ENABLED=true. Failures are recorded and retried next week.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (process.env.BOUNTY_PAYOUTS_ENABLED !== 'true') {
    return NextResponse.json({ skipped: 'BOUNTY_PAYOUTS_ENABLED is not true' });
  }
  if (!stripeKey()) return stripeUnavailable();

  const db = serviceClient();
  const { data, error } = await db.rpc('admin_bounty_payouts_due');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: { user_id: string; amount_cents: number; transfer?: string; error?: string }[] =
    [];
  for (const due of (data ?? []) as Due[]) {
    const group = payoutKey(due.user_id, [...due.claim_ids, ...(due.earning_ids ?? [])]);
    let transfer: string | null = null;
    let failure: string | null = null;
    try {
      // A transfer from an earlier run whose bookkeeping failed: record it, never send it twice.
      const prior = await stripe<{ data: Transfer[] }>('GET', '/transfers', {
        transfer_group: group,
        limit: 1,
      });
      transfer =
        prior.data[0]?.id ??
        (
          await stripe<Transfer>(
            'POST',
            '/transfers',
            {
              amount: due.amount_cents,
              currency: 'usd',
              destination: due.stripe_account_id,
              transfer_group: group,
              description: 'htg.chat earnings',
              metadata: {
                user_id: due.user_id,
                claims: due.claim_ids.length,
                peek_pool: due.earning_ids?.length ?? 0,
              },
            },
            group,
          )
        ).id;
    } catch (e) {
      failure = e instanceof Error ? e.message : 'transfer_failed';
    }

    const { error: recordError } = await db.rpc('admin_record_bounty_payout', {
      p_user: due.user_id,
      p_claims: due.claim_ids,
      p_amount: due.amount_cents,
      p_method: 'stripe',
      p_transfer: transfer,
      p_error: failure,
      p_earnings: due.earning_ids ?? [],
    });
    results.push({
      user_id: due.user_id,
      amount_cents: due.amount_cents,
      ...(transfer ? { transfer } : {}),
      ...(failure || recordError ? { error: failure ?? recordError?.message } : {}),
    });
  }

  return NextResponse.json({ paid: results.filter((r) => !r.error).length, results });
}
