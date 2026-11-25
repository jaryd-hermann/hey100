import type { Href } from 'expo-router';

import type { Me } from '@/features/account/useMe';
import { shift } from '@/theme/tokens';

export type StepId = 'how' | 'you' | 'product' | 'revenue' | 'key' | 'verified' | 'notifications' | 'placed';

/** The 8-segment progress bar, in order. */
export const STEPS: StepId[] = ['how', 'you', 'product', 'revenue', 'key', 'verified', 'notifications', 'placed'];

export const STEP_COLOR: Record<StepId, string> = {
  how: shift.yellow,
  you: shift.dark,
  product: shift.dark,
  revenue: shift.blue,
  key: shift.cyan,
  verified: shift.magenta,
  notifications: shift.violet,
  placed: shift.yellow,
};

export const STEP_ROUTE: Record<StepId, Href> = {
  how: '/onboarding/how',
  you: '/onboarding/you',
  product: '/onboarding/product',
  revenue: '/onboarding/revenue',
  key: '/onboarding/revenue',
  verified: '/onboarding/verified',
  notifications: '/onboarding/notifications',
  placed: '/onboarding/placed',
};

/**
 * `profiles.onboarding_step` only records the steps that leave no data behind:
 * the verified ticket and the notifications ask. Everything else is read from
 * what the account already has, so a reinstall resumes at the right screen.
 */
export const SAVED_STEP = {
  sawVerified: 'notifications',
  sawNotifications: 'ready',
} as const;

export function stepFor(me: Me): StepId {
  const p = me.profile;
  if (!p.terms_accepted_at || !p.ai_consent_at) return 'how';
  if (!p.name.trim() || !p.avatar_path) return 'you';
  if (!me.product) return 'product';
  if (me.revenue?.status !== 'verified') return 'revenue';
  if (p.onboarding_step === SAVED_STEP.sawNotifications || p.onboarding_step === 'placed') return 'placed';
  if (p.onboarding_step === SAVED_STEP.sawVerified) return 'notifications';
  return 'verified';
}

/** Black text on the bright steps, white on blue, violet and dark. */
export function inkOn(color: string): string {
  return color === shift.blue || color === shift.violet || color === shift.dark ? '#FFFFFF' : '#111111';
}
