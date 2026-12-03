import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { accountReady, verifyStripeSignature, type StripeAccount } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

/** Connect webhook: `account.updated` keeps app.payout_accounts readiness in step with Stripe. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'webhook_unconfigured' }, { status: 503 });
  }
  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get('stripe-signature'), secret)) {
    return NextResponse.json({ error: 'bad_signature' }, { status: 400 });
  }

  const event = JSON.parse(payload) as { type: string; data: { object: StripeAccount } };
  if (event.type !== 'account.updated') return NextResponse.json({ ignored: event.type });

  const account = event.data.object;
  const { error } = await serviceClient().rpc('admin_set_payout_status_by_account', {
    p_account: account.id,
    p_country: account.country,
    p_details: account.details_submitted,
    p_enabled: accountReady(account),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
