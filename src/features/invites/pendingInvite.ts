import * as SecureStore from 'expo-secure-store';

import type { Me } from '@/features/account/useMe';
import { signOut } from '@/features/auth/signIn';
import { captureEvent } from '@/lib/analytics';
import { getSupabase } from '@/lib/supabase';

const KEY = 'htg.pendingInvite';
/** The check feels deliberate rather than instant. */
const MIN_CHECK_MS = 3000;

export type Inviter = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  product_name: string | null;
  band_label: string | null;
  /** Only when the inviter shares exact MRR. */
  exact_mrr_cents: number | null;
  verified: boolean;
  group_label: string | null;
  member_since: string | null;
};

export type InviteStatus =
  | {
      valid: true;
      credits: number;
      /** The inviter is on a live bounty (D48), so the splash must disclose a possible reward. */
      may_earn?: boolean;
      inviter: Inviter;
    }
  | { valid: false };

/** Checks a code before sign-in and keeps it (on this device) until the account exists. */
export async function checkInviteCode(raw: string): Promise<InviteStatus> {
  const code = raw.trim().toUpperCase();
  const [result] = await Promise.all([
    getSupabase()?.rpc('invite_code_status', { p_code: code }),
    new Promise((resolve) => setTimeout(resolve, MIN_CHECK_MS)),
  ]);
  const status = (result?.data ?? { valid: false }) as InviteStatus;
  if (status.valid) await SecureStore.setItemAsync(KEY, code).catch(() => {});
  return status.valid ? status : { valid: false };
}

/** Redeems a saved code once signed in. Credits are granted later, on placement + subscription. */
export async function redeemPendingInvite(): Promise<void> {
  const code = await SecureStore.getItemAsync(KEY).catch(() => null);
  if (!code) return;
  const { error } = (await getSupabase()?.rpc('redeem_invite', { p_code: code })) ?? {
    error: null,
  };
  if (!error) {
    captureEvent('invite_redeemed');
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
  }
}

export function hasAccess(me: Pick<Me, 'profile'>): boolean {
  return !!me.profile.access_granted_at || me.profile.is_admin || me.profile.is_official;
}

/**
 * A new account that never gave a valid code: remove the empty account (it holds
 * nothing yet) and sign out, so the person lands back on the code step.
 */
export async function turnAwayNewAccount(): Promise<void> {
  await getSupabase()
    ?.functions.invoke('delete-account', { method: 'POST' })
    .catch(() => undefined);
  await signOut();
}
