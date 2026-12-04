import { NextResponse } from 'next/server';

import { onboardingLink, payoutAccount, savePayoutAccount } from '@/lib/payouts';
import {
  PAYOUT_COUNTRIES,
  platformCountry,
  stripe,
  stripeKey,
  stripeUnavailable,
  type StripeAccount,
} from '@/lib/stripe';
import { serverSupabase } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';

const back = (origin: string, error?: string) =>
  NextResponse.redirect(new URL(error ? `/earnings?error=${error}` : '/earnings', origin), 303);

/** [B4] "Set up payouts": creates (once) the founder's Connect Express account, then sends them to Stripe. */
export async function POST(req: Request) {
  return start(req, async () => {
    const form = await req.formData();
    const c = form.get('country');
    return typeof c === 'string' ? c.toUpperCase() : null;
  });
}

/** Stripe's refresh_url for an expired link: same account, fresh link. */
export async function GET(req: Request) {
  return start(req, async () => null);
}

async function start(req: Request, country: () => Promise<string | null>) {
  const origin = new URL(req.url).origin;
  if (!stripeKey()) return stripeUnavailable();
  const db = await serverSupabase();
  const { data: auth } = await db.auth.getUser();
  const user = auth.user;
  if (!user) return back(origin);

  try {
    let accountId = (await payoutAccount(user.id))?.stripe_account_id ?? null;
    if (!accountId) {
      const cc = await country();
      if (!cc || !PAYOUT_COUNTRIES.some(([code]) => code === cc)) return back(origin, 'country');
      const account = await stripe<StripeAccount>(
        'POST',
        '/accounts',
        {
          type: 'express',
          country: cc,
          email: user.email,
          capabilities: { transfers: { requested: true } },
          tos_acceptance: cc === platformCountry() ? undefined : { service_agreement: 'recipient' },
          metadata: { user_id: user.id },
        },
        // Stripe replays stored errors for 24h on the same key, so only dedupe double taps.
        `payout-account:${user.id}:${cc}:${Math.floor(Date.now() / 600_000)}`,
      );
      await savePayoutAccount(user.id, account);
      accountId = account.id;
    }
    return NextResponse.redirect(await onboardingLink(accountId, origin), 303);
  } catch (e) {
    console.error('payout onboarding failed', e instanceof Error ? e.message : e);
    return back(origin, 'onboarding');
  }
}
