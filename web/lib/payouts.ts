import { serviceClient } from './questionAgent';
import { accountReady, stripe, type StripeAccount } from './stripe';

export type PayoutAccountRow = {
  user_id: string;
  stripe_account_id: string;
  country: string | null;
  details_submitted: boolean;
  payouts_enabled: boolean;
};

/** app.payout_accounts row for a user (service role only). */
export async function payoutAccount(userId: string): Promise<PayoutAccountRow | null> {
  const { data, error } = await serviceClient().rpc('admin_payout_account', { p_user: userId });
  if (error) throw new Error(error.message);
  return (data as PayoutAccountRow | null) ?? null;
}

/** Stores the Connect account and its readiness (payouts_enabled means transfers can land). */
export async function savePayoutAccount(userId: string, account: StripeAccount) {
  const { error } = await serviceClient().rpc('admin_set_payout_account', {
    p_user: userId,
    p_account: account.id,
    p_country: account.country,
    p_details: account.details_submitted,
    p_enabled: accountReady(account),
  });
  if (error) throw new Error(error.message);
}

/** A one-time Stripe-hosted onboarding link; Stripe sends expired links to refresh_url. */
export async function onboardingLink(accountId: string, origin: string): Promise<string> {
  const link = await stripe<{ url: string }>('POST', '/account_links', {
    account: accountId,
    type: 'account_onboarding',
    refresh_url: `${origin}/api/payouts/onboard`,
    return_url: `${origin}/api/payouts/return`,
  });
  return link.url;
}
