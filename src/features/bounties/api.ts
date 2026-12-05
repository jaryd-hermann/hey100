import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { THREADS_KEY } from '@/features/dms/api';
import { captureEvent } from '@/lib/analytics';
import { WEB } from '@/lib/links';
import { getSupabase, type Db } from '@/lib/supabase';

export const BOUNTY_TERMS_URL = `${WEB}/terms#bounties`;
/** Payouts are set up and sent on the web (Stripe Connect); the app only reads earnings. */
export const EARNINGS_URL = `${WEB}/earnings`;

/** Why someone can't accept a bounty (`app.bounty_accept_blocker`). */
export type BountyBlocker =
  'paused' | 'banned' | 'cannot_invite' | 'unverified' | 'too_new' | 'too_many';

export type PaidPlan = 'member' | 'pro' | 'ultimate';

/** Band and product only; exact MRR is never shown on bounty screens. */
export type BountyPerson = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  product_name: string | null;
  band_label: string | null;
};

export type BountyItem = {
  id: string;
  band_id: string;
  band_label: string;
  category: string | null;
  /** Null means any category. */
  category_label: string | null;
  /** The base (Pro, 1×) reward; it locks when you accept. */
  reward_cents: number;
  slots: number;
  slots_left: number;
  ends_at: string;
  accepted: boolean;
  hunters: BountyPerson[];
};

export type BountiesBoard = {
  /** Server kill switch (`bounties_enabled`). */
  enabled: boolean;
  blocker: BountyBlocker | null;
  code: string | null;
  multipliers: Partial<Record<PaidPlan, number>>;
  my_active: number;
  items: BountyItem[];
};

export type ClaimStatus = 'reserved' | 'qualified' | 'payable' | 'paid' | 'void';

export type BountyFounder = BountyPerson & {
  since: string;
  /** `code_used`: they redeemed your code after you accepted but haven't matched yet. */
  status: ClaimStatus | 'code_used';
  answers: number;
  answers_needed: number;
  amount_cents: number | null;
  plan?: PaidPlan;
  answer_deadline?: string;
  renews_at?: string | null;
  paid_at?: string | null;
  void_reason?: string | null;
  review?: boolean;
  verified?: boolean;
  subscribed?: boolean;
};

export type MyBounty = {
  bounty_id: string;
  band_label: string;
  category_label: string;
  price_cents: number;
  accepted_at: string;
  ends_at: string;
  status: 'draft' | 'live' | 'closed';
  slots: number;
  slots_left: number;
  show_on_board: boolean;
  founders: BountyFounder[];
};

export type EarningsEntry = {
  id: string;
  /** Peek Pool months (D53) sit next to bounties. */
  source?: 'bounty' | 'peek_pool';
  name: string;
  label: string;
  group_label?: string | null;
  status: ClaimStatus;
  amount_cents: number;
  at: string;
  void_reason: string | null;
};

export type MyEarnings = {
  payable_cents: number;
  bounty_payable_cents?: number;
  pool_payable_cents?: number;
  /** This month's live Peek Pool estimate; payable once the month closes. */
  pool_pending_cents?: number;
  pending_cents: number;
  paid_cents: number;
  min_payout_cents: number;
  /** YYYY-MM-DD, the Monday payouts next run. */
  next_payout: string;
  payouts_ready: boolean;
  history: EarningsEntry[];
};

export const BOUNTIES_KEY = ['bounties'] as const;
export const boardKey = [...BOUNTIES_KEY, 'board'] as const;
export const myBountiesKey = [...BOUNTIES_KEY, 'mine'] as const;
export const earningsKey = [...BOUNTIES_KEY, 'earnings'] as const;

function need(): Db {
  const db = getSupabase();
  if (!db) throw new Error('Supabase is not configured');
  return db;
}

export function useBountiesBoard({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: boardKey,
    enabled,
    queryFn: async () => {
      const { data, error } = await need().rpc('bounties_board');
      if (error) throw error;
      return data as unknown as BountiesBoard | null;
    },
  });
}

export function useMyBounties({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: myBountiesKey,
    enabled,
    queryFn: async () => {
      const { data, error } = await need().rpc('my_bounties');
      if (error) throw error;
      return (data ?? []) as unknown as MyBounty[];
    },
  });
}

export function useMyEarnings({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: earningsKey,
    enabled,
    queryFn: async () => {
      const { data, error } = await need().rpc('my_earnings');
      if (error) throw error;
      return data as unknown as MyEarnings | null;
    },
  });
}

export type AcceptResult = { accept_id: string; thread_id: string | null; price_cents: number };

/** [B2a] Locks the price and triggers Jaryd's DM. */
export function useAcceptBounty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bountyId: string; show: boolean; agree: boolean }) => {
      const { data, error } = await need().rpc('accept_bounty', {
        p_bounty: input.bountyId,
        p_show: input.show,
        p_agree: input.agree,
      });
      if (error) throw new Error(error.message);
      return data as unknown as AcceptResult;
    },
    onSuccess: (result) => {
      captureEvent('bounty_accepted', { price_cents: result.price_cents });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: BOUNTIES_KEY });
      void queryClient.invalidateQueries({ queryKey: THREADS_KEY });
    },
  });
}

/** Show or hide yourself on a bounty's "Who's on this". */
export function useSetBountyVisibility() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bountyId: string; show: boolean }) => {
      const { error } = await need().rpc('set_bounty_visibility', {
        p_bounty: input.bountyId,
        p_show: input.show,
      });
      if (error) throw new Error(error.message);
    },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: myBountiesKey });
      const prev = queryClient.getQueryData<MyBounty[]>(myBountiesKey);
      queryClient.setQueryData<MyBounty[]>(myBountiesKey, (rows) =>
        rows?.map((r) =>
          r.bounty_id === input.bountyId ? { ...r, show_on_board: input.show } : r,
        ),
      );
      return { prev };
    },
    onError: (_error, _input, context) => {
      if (context?.prev) queryClient.setQueryData(myBountiesKey, context.prev);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: BOUNTIES_KEY });
    },
  });
}

/** Cents → "$1,000" (no decimals when whole) or "$12.50". */
export function formatMoney(cents: number | null | undefined): string {
  const value = (cents ?? 0) / 100;
  const whole = Number.isInteger(value);
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })}`;
}

const PLAN_ORDER: PaidPlan[] = ['member', 'pro', 'ultimate'];
const PLAN_NAME: Record<PaidPlan, string> = { member: 'Member', pro: 'Pro', ultimate: 'Ultimate' };

export const planName = (plan: PaidPlan) => PLAN_NAME[plan];

/** Plans with a multiplier above zero, cheapest first. */
export function planMultipliers(multipliers: BountiesBoard['multipliers'] | undefined) {
  return PLAN_ORDER.flatMap((plan) => {
    const x = Number(multipliers?.[plan] ?? 0);
    return x > 0 ? [{ plan, name: PLAN_NAME[plan], x }] : [];
  });
}

export const formatMultiplier = (x: number) => `${x}\u00D7`;

/** "Paid plan required" copy with the live multipliers. */
export function multiplierLine(multipliers: BountiesBoard['multipliers'] | undefined): string {
  const plans = planMultipliers(multipliers);
  if (!plans.length) return 'The founder you invite needs a paid plan.';
  return `The founder you invite needs a paid plan. You get ${plans
    .map((p) => `${formatMultiplier(p.x)} for ${p.name}`)
    .join(', ')}.`;
}

/** The most one claim can pay on this board: top reward × top multiplier. */
export function maxPayout(board: BountiesBoard | null | undefined): number {
  if (!board?.items.length) return 0;
  const reward = Math.max(...board.items.map((i) => i.reward_cents));
  const x = Math.max(0, ...planMultipliers(board.multipliers).map((p) => p.x));
  return Math.round(reward * x);
}

export function blockerText(blocker: BountyBlocker, myActive = 0): string {
  switch (blocker) {
    case 'paused':
      return 'Bounties are paused right now. Check back soon.';
    case 'banned':
      return 'This account can\u2019t take bounties.';
    case 'cannot_invite':
      return 'You can take bounties once you can invite founders: placed in your group and on a paid plan.';
    case 'unverified':
      return 'Verify your revenue through Stripe or RevenueCat to take a bounty.';
    case 'too_new':
      return 'Your account is a little too new to take bounties. Check back in a few days.';
    case 'too_many':
      return `You\u2019re on ${myActive || 'the most'} bounties at once. One needs to end before you take another.`;
  }
}

/** Errors `accept_bounty` raises, as something a person can act on. */
export function acceptErrorText(message: string, myActive = 0): string {
  const code = message.trim();
  if (code === 'terms_required') return 'Agree to the bounty terms first.';
  if (code === 'bounty_closed') return 'This bounty has closed.';
  if (code === 'no_slots') return 'Every slot on this bounty is taken.';
  if (['paused', 'banned', 'cannot_invite', 'unverified', 'too_new', 'too_many'].includes(code)) {
    return blockerText(code as BountyBlocker, myActive);
  }
  return 'Could not accept. Try again.';
}

/** "12 Dec". */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Whole days until `iso`, at least 0. */
export function daysLeft(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 86_400_000));
}

/** "Mon 8 Dec" from a YYYY-MM-DD date, read as a local date. */
export function payoutDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function voidReasonText(reason: string | null | undefined): string {
  switch (reason) {
    case 'refunded':
      return 'Subscription ended before renewal';
    case 'no_answers':
      return 'Didn\u2019t answer in time';
    case 'banned':
      return 'Account closed';
    default:
      return 'Voided by htg.chat';
  }
}
