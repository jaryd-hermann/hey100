import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

type Sql = NeonQueryFunction<false, false>;

let sql: Sql | null = null;

export function db(): Sql {
  if (!sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('Database is not configured (DATABASE_URL missing)');
    sql = neon(url);
  }
  return sql;
}

/** Each successful referral moves the referrer ahead of one day's worth of signups. */
export const REFERRAL_BOOST_MS = 24 * 60 * 60 * 1000;

export async function positionOf(client: Sql, score: number, id: number) {
  const [row] = await client`
    SELECT count(*)::int AS ahead FROM waitlist WHERE (score, id) < (${score}, ${id})
  `;
  return (row?.ahead ?? 0) + 1;
}

export async function countAll(client: Sql) {
  const [row] = await client`SELECT count(*)::int AS n FROM waitlist`;
  return row?.n ?? 0;
}

const ENDPOINT = 'https://api.resend.com/emails';
const TIMEOUT_MS = 5000;
const SANDBOX_FROM = 'htg.chat <onboarding@resend.dev>';

export async function notifySignup({
  id,
  email,
  position,
  count,
  code,
  referredBy,
  productUrl,
  revenueBand,
  phone,
  social,
  socialPlatform,
  appliedAt,
  reapplied,
}: {
  id: number;
  email: string;
  position: number;
  count: number;
  code: string;
  referredBy: string | null;
  productUrl: string;
  revenueBand: string;
  phone: string;
  social: string | null;
  socialPlatform: string | null;
  appliedAt: number;
  reapplied: boolean;
}) {
  const lines = [
    `Email: ${email}`,
    `Product: ${productUrl}`,
    `Revenue: ${revenueBand}`,
    `Phone: ${phone === 'ios' ? 'iOS' : 'Android'}`,
    `Social: ${social ? `${social} (${{ linkedin: 'LinkedIn', instagram: 'Instagram', x: 'X' }[socialPlatform ?? ''] ?? 'link'})` : '(none)'}`,
    `Position: #${position} of ${count}`,
    `Referral code: ${code}`,
    referredBy ? `Referred by: ${referredBy}` : null,
  ].filter(Boolean) as string[];

  await sendNotify({
    idempotencyKey: `waitlist-apply/${id}/${appliedAt}`,
    replyTo: email,
    subject: `htg.chat ${reapplied ? 'updated application' : 'application'} #${position}: ${email} · ${revenueBand}`,
    lines,
  });
}

/** Someone entered their email; the rest of the application may never come. */
export async function notifyStarted({
  id,
  email,
  position,
  count,
  referredBy,
}: {
  id: number;
  email: string;
  position: number;
  count: number;
  referredBy: string | null;
}) {
  await sendNotify({
    idempotencyKey: `waitlist-start/${id}`,
    replyTo: email,
    subject: `htg.chat sign-up #${position}: ${email}`,
    lines: [
      `Email: ${email}`,
      `Position: #${position} of ${count}`,
      referredBy ? `Referred by: ${referredBy}` : null,
      'Application not finished yet. You get a second email if they complete it.',
    ].filter(Boolean) as string[],
  });
}

async function sendNotify({
  idempotencyKey,
  replyTo,
  subject,
  lines,
}: {
  idempotencyKey: string;
  replyTo: string;
  subject: string;
  lines: string[];
}) {
  const key = process.env.NOTIFY_RESEND_KEY || process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_TO;
  if (!key || !to) return;

  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: process.env.NOTIFY_FROM || SANDBOX_FROM,
        to: [to],
        reply_to: replyTo,
        subject,
        text: lines.join('\n'),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error('notify failed', res.status, await res.text().catch(() => ''));
  } catch (err) {
    console.error('notify error', err);
  }
}

/** Confirmation to the person who just joined. A failure must not undo the signup. */
export async function welcomeSignup(email: string) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const secret = process.env.WAITLIST_WELCOME_SECRET;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!base || !secret) return;

  try {
    const res = await fetch(`${base}/functions/v1/waitlist-welcome`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-welcome-secret': secret,
        ...(anon ? { apikey: anon, Authorization: `Bearer ${anon}` } : {}),
      },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error('welcome failed', res.status, await res.text().catch(() => ''));
  } catch (err) {
    console.error('welcome error', err);
  }
}
