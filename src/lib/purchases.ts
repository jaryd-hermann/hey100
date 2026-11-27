import { Linking, Platform } from 'react-native';

import { captureEvent } from './analytics';
import { config } from './config';
import { hasNativeModule } from './nativeModule';
import { getSupabase } from './supabase';

export type PaidPlan = 'member' | 'pro' | 'ultimate';

/** Highest first: RevenueCat entitlements and `htg_{plan}_monthly` products share these ids. */
export const PAID_PLANS: PaidPlan[] = ['ultimate', 'pro', 'member'];

export type CustomerInfoLike = {
  entitlements: { active: Record<string, unknown> };
  activeSubscriptions?: string[];
};

type StorePackage = { identifier: string; product: { identifier: string; priceString: string } };

type PurchaseError = Error & { userCancelled?: boolean; code?: number | string };

type PurchasesModule = {
  default: {
    setLogLevel: (level: unknown) => void;
    configure: (options: { apiKey: string; appUserID?: string }) => void;
    logIn: (userId: string) => Promise<{ customerInfo: CustomerInfoLike }>;
    logOut: () => Promise<{ customerInfo: CustomerInfoLike }>;
    getOfferings: () => Promise<{
      current: { availablePackages: StorePackage[] } | null;
      all: Record<string, { availablePackages: StorePackage[] }>;
    }>;
    purchasePackage: (pkg: StorePackage) => Promise<{ customerInfo: CustomerInfoLike }>;
    restorePurchases: () => Promise<CustomerInfoLike>;
    showManageSubscriptions: () => Promise<void>;
  };
  LOG_LEVEL: { VERBOSE: unknown; WARN: unknown };
};

let booted = false;

function native(): PurchasesModule | null {
  if (Platform.OS === 'web') return null;
  if (!config.revenueCatAppleKey?.startsWith('appl_')) return null;
  if (!hasNativeModule('RNPurchases')) return null;
  try {
    return require('react-native-purchases') as PurchasesModule;
  } catch {
    return null;
  }
}

function sdk() {
  return booted ? (native()?.default ?? null) : null;
}

function planOf(id: string): PaidPlan | null {
  const value = id.toLowerCase();
  return PAID_PLANS.find((plan) => value === plan || value.startsWith(`htg_${plan}_`)) ?? null;
}

/** Highest active plan on the device. The server (`profiles.plan`) still decides access. */
export function planFrom(info: CustomerInfoLike | null | undefined): PaidPlan | null {
  if (!info) return null;
  const ids = [...Object.keys(info.entitlements.active), ...(info.activeSubscriptions ?? [])];
  return PAID_PLANS.find((plan) => ids.some((id) => planOf(id) === plan)) ?? null;
}

/** Safe in Expo Go and before a native rebuild: missing binaries become a no-op. */
export function initPurchases(): void {
  if (booted) return;
  const mod = native();
  const apiKey = config.revenueCatAppleKey;
  if (!mod || !apiKey) return;
  try {
    mod.default.setLogLevel(__DEV__ ? mod.LOG_LEVEL.VERBOSE : mod.LOG_LEVEL.WARN);
    mod.default.configure({ apiKey });
    booted = true;
  } catch {
    // Native module is in the JS bundle but not in this binary yet.
  }
}

/** The RevenueCat app user id must be the Supabase user id; the webhook relies on it. */
export async function loginPurchases(userId: string): Promise<void> {
  try {
    await sdk()?.logIn(userId);
  } catch (error) {
    console.warn('[purchases] login failed:', error);
  }
}

export async function logoutPurchases(): Promise<void> {
  try {
    await sdk()?.logOut();
  } catch {
    // A stale binary or an already-anonymous user should not block sign-out.
  }
}

/** Read by name so the project's current offering can stay on the old Hey100 set. */
const OFFERING = 'htg';

async function packages(): Promise<Partial<Record<PaidPlan, StorePackage>>> {
  const offerings = await sdk()?.getOfferings();
  const out: Partial<Record<PaidPlan, StorePackage>> = {};
  const offering = offerings?.all?.[OFFERING] ?? offerings?.current;
  for (const pkg of offering?.availablePackages ?? []) {
    const plan = planOf(pkg.identifier) ?? planOf(pkg.product.identifier);
    if (plan && !out[plan]) out[plan] = pkg;
  }
  return out;
}

/** Store prices per plan, e.g. `$17.99`. Empty before billing is configured. */
export async function getPlanPrices(): Promise<Partial<Record<PaidPlan, string>>> {
  try {
    const found = await packages();
    return Object.fromEntries(
      Object.entries(found).map(([plan, pkg]) => [plan, pkg.product.priceString]),
    );
  } catch {
    return {};
  }
}

const UNAVAILABLE = 'Billing needs a device build with the App Store.';

export async function purchasePlan(
  plan: PaidPlan,
): Promise<
  | { status: 'purchased'; plan: PaidPlan | null }
  | { status: 'cancelled' }
  | { status: 'unavailable'; message: string }
> {
  const purchases = sdk();
  if (!purchases) return { status: 'unavailable', message: UNAVAILABLE };
  try {
    const pkg = (await packages())[plan];
    if (!pkg) return { status: 'unavailable', message: 'This plan is not in the store yet.' };
    const { customerInfo } = await purchases.purchasePackage(pkg);
    captureEvent('plan_purchased', { plan });
    return { status: 'purchased', plan: planFrom(customerInfo) };
  } catch (error) {
    const next = error as PurchaseError;
    captureEvent(next.userCancelled ? 'purchase_cancelled' : 'purchase_failed', { plan });
    if (next.userCancelled) return { status: 'cancelled' };
    return { status: 'unavailable', message: next.message || 'Purchase did not finish.' };
  }
}

export async function restorePurchases(): Promise<{ plan: PaidPlan | null } | { message: string }> {
  const purchases = sdk();
  if (!purchases) return { message: UNAVAILABLE };
  try {
    return { plan: planFrom(await purchases.restorePurchases()) };
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Restore did not finish.' };
  }
}

/** Asks the server to re-read RevenueCat so access doesn't wait for the webhook. */
export async function syncPlan(): Promise<string | null> {
  const { data, error } =
    (await getSupabase()?.functions.invoke('sync-plan', { method: 'POST' })) ?? {};
  if (error) return null;
  return (data as { plan?: string } | null)?.plan ?? null;
}

const APPLE_SUBSCRIPTIONS = 'https://apps.apple.com/account/subscriptions';

export async function manageSubscriptions(): Promise<void> {
  try {
    const purchases = sdk();
    if (purchases) return await purchases.showManageSubscriptions();
  } catch {
    // Fall through to Apple's page.
  }
  await Linking.openURL(APPLE_SUBSCRIPTIONS);
}
