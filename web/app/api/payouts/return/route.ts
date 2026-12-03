import { NextResponse } from 'next/server';

import { payoutAccount, savePayoutAccount } from '@/lib/payouts';
import { stripe, stripeKey, stripeUnavailable, type StripeAccount } from '@/lib/stripe';
import { serverSupabase } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';

/** Stripe's return_url: re-read the account now rather than waiting for the webhook. */
export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  if (!stripeKey()) return stripeUnavailable();
  const db = await serverSupabase();
  const { data: auth } = await db.auth.getUser();
  if (auth.user) {
    try {
      const row = await payoutAccount(auth.user.id);
      if (row) {
        const account = await stripe<StripeAccount>('GET', `/accounts/${row.stripe_account_id}`);
        await savePayoutAccount(auth.user.id, account);
      }
    } catch (e) {
      console.error('payout return sync failed', e instanceof Error ? e.message : e);
    }
  }
  return NextResponse.redirect(new URL('/earnings?payouts=updated', origin), 303);
}
