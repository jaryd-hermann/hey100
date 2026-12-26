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

type IntroPrice = {
  priceString: string;
  cycles: number;
  periodUnit: string;
  periodNumberOfUnits: number;
};

type StorePackage = {
  identifier: string;
  product: { identifier: string; priceString: string; introPrice?: IntroPrice | null };
};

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
    checkTrialOrIntroductoryPriceEligibility: (
      productIds: string[],
    ) => Promise<Record<string, { status: number }>>;
  };
  LOG_LEVEL: { VERBOSE: unknown; WARN: unknown };
};

let booted = false;
let pendingIdentity: Promise<void> = Promise.resolve();

/** Apple key on iOS, Google key on Android. Never cross-wire — wrong store key breaks billing. */
function revenueCatKey(): string | undefined {
  if (Platform.OS === 'ios') {
    const key = config.revenueCatAppleKey;
    return key?.startsWith('appl_') ? key : undefined;
  }
  if (Platform.OS === 'android') {
    const key = config.revenueCatGoogleKey;
    return key?.startsWith('goog_') ? key : undefined;
  }
  return undefined;
}

function native(): PurchasesModule | null {
  if (Platform.OS === 'web') return null;
  if (!revenueCatKey()) return null;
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
  const apiKey = revenueCatKey();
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
export function loginPurchases(userId: string): Promise<void> {
  const next = pendingIdentity.then(async () => {
    try {
      await sdk()?.logIn(userId);
    } catch (error) {
      console.warn('[purchases] login failed:', error);
    }
  });
  pendingIdentity = next;
  return next;
}

export function logoutPurchases(): Promise<void> {
  const next = pendingIdentity.then(async () => {
    try {
      await sdk()?.logOut();
    } catch {
      // A stale binary or an already-anonymous user should not block sign-out.
    }
  });
  pendingIdentity = next;
  return next;
}

/** Waits for any in-flight RevenueCat logIn/logOut to settle before reading or syncing entitlements. */
export function waitForPurchasesIdentity(): Promise<void> {
  return pendingIdentity;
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

/** RevenueCat's INTRO_ELIGIBILITY_STATUS_ELIGIBLE. Unknown counts as not eligible. */
const INTRO_ELIGIBLE = 2;

export type PlanIntro = { price: string; cycles: number; unit: 'day' | 'week' | 'month' | 'year' };

/**
 * Store introductory offers this user can still get, per plan. Apple allows one
 * per subscription group; Play has its own rules. Only show when eligible.
 */
export async function getPlanIntros(): Promise<Partial<Record<PaidPlan, PlanIntro>>> {
  const purchases = sdk();
  if (!purchases) return {};
  try {
    const found = Object.entries(await packages()).filter(([, pkg]) => pkg.product.introPrice);
    if (!found.length) return {};
    const eligibility = await purchases.checkTrialOrIntroductoryPriceEligibility(
      found.map(([, pkg]) => pkg.product.identifier),
    );
    const out: Partial<Record<PaidPlan, PlanIntro>> = {};
    for (const [plan, pkg] of found) {
      const intro = pkg.product.introPrice!;
      if (eligibility[pkg.product.identifier]?.status !== INTRO_ELIGIBLE) continue;
      out[plan as PaidPlan] = {
        price: intro.priceString,
        cycles: intro.cycles * Math.max(1, intro.periodNumberOfUnits),
        unit: intro.periodUnit.toLowerCase() as PlanIntro['unit'],
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** "3 months", "1 week". */
export function introLength(intro: PlanIntro): string {
  return `${intro.cycles} ${intro.unit}${intro.cycles === 1 ? '' : 's'}`;
}

const UNAVAILABLE =
  Platform.OS === 'android'
    ? 'Billing needs a device build with Google Play.'
    : 'Billing needs a device build with the App Store.';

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

const STORE_SUBSCRIPTIONS =
  Platform.OS === 'android'
    ? 'https://play.google.com/store/account/subscriptions'
    : 'https://apps.apple.com/account/subscriptions';

/** Fallback URL when RevenueCat's manage sheet is unavailable. */
export function storeSubscriptionsUrl(): string {
  return STORE_SUBSCRIPTIONS;
}

export function storeAccountLabel(): string {
  return Platform.OS === 'android' ? 'Google account' : 'Apple ID';
}

export function storeName(): string {
  return Platform.OS === 'android' ? 'Google Play' : 'App Store';
}

export async function manageSubscriptions(): Promise<void> {
  try {
    const purchases = sdk();
    if (purchases) return await purchases.showManageSubscriptions();
  } catch {
    // Fall through to the store's subscriptions page.
  }
  await Linking.openURL(STORE_SUBSCRIPTIONS);
}
