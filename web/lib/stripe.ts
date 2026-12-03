import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { NextResponse } from 'next/server';

const API = 'https://api.stripe.com/v1';

/** The platform key (bounty payouts), separate from founders' restricted revenue keys. */
export const stripeKey = () => process.env.STRIPE_SECRET_KEY || null;

export const stripeUnavailable = () =>
  NextResponse.json(
    { error: 'stripe_unconfigured', message: 'Payouts are not set up on this server yet.' },
    { status: 503 },
  );

export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

type Params = Record<string, unknown>;

/** Stripe's form encoding: nested objects as a[b]=c, arrays as a[0]=c. */
function encode(params: Params, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => encode({ [i]: item }, key, out));
    else if (typeof v === 'object') encode(v as Params, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe<T>(
  method: 'GET' | 'POST',
  path: string,
  params: Params = {},
  idempotencyKey?: string,
): Promise<T> {
  const key = stripeKey();
  if (!key) throw new StripeError('stripe_unconfigured', 503, 'stripe_unconfigured');
  const body = encode(params);
  const url = method === 'GET' && body.size ? `${API}${path}?${body}` : `${API}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: method === 'POST' ? body : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string };
  };
  if (!res.ok) {
    throw new StripeError(
      json.error?.message ?? `stripe_${res.status}`,
      res.status,
      json.error?.code ?? null,
    );
  }
  return json as T;
}

export type StripeAccount = {
  id: string;
  country: string | null;
  details_submitted: boolean;
  payouts_enabled: boolean;
  capabilities?: { transfers?: 'active' | 'inactive' | 'pending' };
};

/** Ready for weekly transfers: bank details in and the transfers capability live. */
export const accountReady = (a: StripeAccount) =>
  a.payouts_enabled && a.capabilities?.transfers === 'active';

/** Verifies a Stripe-Signature header (v1, HMAC-SHA256) within a 5-minute window. */
export function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
): boolean {
  if (!header) return false;
  const parts = header.split(',').map((p) => p.split('=') as [string, string]);
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = Buffer.from(
    createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex'),
  );
  return sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Same user and same claims always map to the same key, so a retry never pays twice. */
export function payoutKey(userId: string, claimIds: string[]) {
  const digest = createHash('sha256')
    .update(`${userId}:${[...claimIds].sort().join(',')}`)
    .digest('hex')
    .slice(0, 32);
  return `bounty_${digest}`;
}

/** The platform's own country: accounts elsewhere use Stripe's cross-border "recipient" agreement. */
export const platformCountry = () => (process.env.STRIPE_PLATFORM_COUNTRY || 'US').toUpperCase();

/** Countries where Stripe Connect Express accounts can receive transfers. */
export const PAYOUT_COUNTRIES: [string, string][] = [
  ['US', 'United States'],
  ['AU', 'Australia'],
  ['AT', 'Austria'],
  ['BE', 'Belgium'],
  ['BG', 'Bulgaria'],
  ['CA', 'Canada'],
  ['HR', 'Croatia'],
  ['CY', 'Cyprus'],
  ['CZ', 'Czech Republic'],
  ['DK', 'Denmark'],
  ['EE', 'Estonia'],
  ['FI', 'Finland'],
  ['FR', 'France'],
  ['DE', 'Germany'],
  ['GI', 'Gibraltar'],
  ['GR', 'Greece'],
  ['HK', 'Hong Kong'],
  ['HU', 'Hungary'],
  ['IE', 'Ireland'],
  ['IT', 'Italy'],
  ['JP', 'Japan'],
  ['LV', 'Latvia'],
  ['LI', 'Liechtenstein'],
  ['LT', 'Lithuania'],
  ['LU', 'Luxembourg'],
  ['MT', 'Malta'],
  ['MX', 'Mexico'],
  ['NL', 'Netherlands'],
  ['NZ', 'New Zealand'],
  ['NO', 'Norway'],
  ['PL', 'Poland'],
  ['PT', 'Portugal'],
  ['RO', 'Romania'],
  ['SG', 'Singapore'],
  ['SK', 'Slovakia'],
  ['SI', 'Slovenia'],
  ['ES', 'Spain'],
  ['SE', 'Sweden'],
  ['CH', 'Switzerland'],
  ['TH', 'Thailand'],
  ['AE', 'United Arab Emirates'],
  ['GB', 'United Kingdom'],
];
