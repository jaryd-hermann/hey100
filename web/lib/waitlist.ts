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

/** How long after the email step to wait for the full application before alerting that it was only started. */
export const STARTED_ALERT_DELAY_MS = 3 * 60 * 1000;

/** Someone entered their email and hasn't finished the application within STARTED_ALERT_DELAY_MS. */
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
      `Still not finished ${STARTED_ALERT_DELAY_MS / 60000} minutes after entering their email. You get a second email if they complete it.`,
    ].filter(Boolean) as string[],
  });
}

/** Sends one email through Resend. Never throws; skips silently without a key or recipient. */
async function sendNotify({
  idempotencyKey,
  to = process.env.NOTIFY_TO,
  replyTo,
  subject,
  lines,
  html,
}: {
  idempotencyKey: string;
  to?: string;
  replyTo?: string;
  subject: string;
  lines: string[];
  html?: string;
}) {
  const key = process.env.NOTIFY_RESEND_KEY || process.env.RESEND_API_KEY;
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
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        text: lines.join('\n'),
        ...(html ? { html } : {}),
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
  const lines = [
    "Thanks for applying to htg.chat. You're on the list.",
    "We'll email you when your invite is ready.",
    '— Jaryd',
  ];
  await sendNotify({
    idempotencyKey: `waitlist-welcome/${email}`,
    to: email,
    replyTo: process.env.NOTIFY_TO,
    subject: "You're on the htg.chat list",
    lines,
    html: lines.map((line) => `<p>${line}</p>`).join(''),
  });
}
