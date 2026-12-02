import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { waitUntil } from '@vercel/functions';
import { NextResponse } from 'next/server';

import {
  countAll,
  db,
  notifyStarted,
  notifySignup,
  positionOf,
  REFERRAL_BOOST_MS,
  STARTED_ALERT_DELAY_MS,
  welcomeSignup,
} from '@/lib/waitlist';

export const runtime = 'nodejs';
/** Must outlast STARTED_ALERT_DELAY_MS, which runs after the response inside waitUntil. */
export const maxDuration = 300;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RATE_LIMIT_PER_MINUTE = 20;

function json(status: number, body: unknown) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function random(n: number) {
  return (
    randomBytes(n * 2)
      .toString('base64url')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
      .slice(0, n) || 'x'.repeat(n)
  );
}

function cleanCode(v: unknown) {
  return String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 32);
}

function cleanProduct(v: unknown) {
  const s = String(v || '')
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, '');
  if (s.length < 4 || s.length > 500 || !/\w+\.\w{2,}/.test(s)) return null;
  return s;
}

const BANDS = ['Pre-revenue', '$0–1k', '$1–5k', '$5–10k', '$10–25k', '$25–50k', '$50k+'];
const PHONES = ['ios', 'android'];

const SOCIAL_BASE: Record<string, string> = {
  linkedin: 'https://www.linkedin.com/in/',
  instagram: 'https://www.instagram.com/',
  x: 'https://x.com/',
};

/** A pasted link is kept as is (platform read from its host); a bare handle becomes the platform's profile URL. */
function cleanSocial(v: unknown, platformRaw: unknown) {
  const s = String(v || '')
    .trim()
    .replace(/[\u0000-\u001f\u007f\s]/g, '')
    .slice(0, 200);
  let platform = SOCIAL_BASE[String(platformRaw)] ? String(platformRaw) : 'linkedin';
  if (!s) return { url: null, platform: null };
  if (/^https?:\/\//i.test(s) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(s)) {
    const url = /^https?:/i.test(s) ? s : `https://${s}`;
    const host = (url.match(/^https?:\/\/(?:www\.)?([^/]+)/i)?.[1] || '').toLowerCase();
    if (host.endsWith('linkedin.com')) platform = 'linkedin';
    else if (host.endsWith('instagram.com')) platform = 'instagram';
    else if (host === 'x.com' || host === 'twitter.com') platform = 'x';
    return { url, platform };
  }
  const handle = s.replace(/^@+/, '').replace(/[^A-Za-z0-9._-]/g, '');
  return handle ? { url: SOCIAL_BASE[platform] + handle, platform } : { url: null, platform: null };
}

type Sql = ReturnType<typeof db>;
type Row = { id: number; code: string; score: number };

/** The applicant's row by email, created on first sight (crediting a valid referrer). */
async function findOrCreate(sql: Sql, email: string, refRaw: unknown) {
  const [existing] = await sql`SELECT id, code, score FROM waitlist WHERE email = ${email}`;
  if (existing) {
    return {
      row: { id: Number(existing.id), code: String(existing.code), score: Number(existing.score) },
      created: false,
      referredBy: null,
    };
  }

  let referrer: { id: number } | null = null;
  const ref = cleanCode(refRaw);
  if (ref) {
    const [r] = await sql`SELECT id, email FROM waitlist WHERE code = ${ref}`;
    if (r && r.email !== email) referrer = { id: Number(r.id) };
  }

  const joinedAt = Date.now();
  const base = (email.split('@')[0] || '').replace(/[^a-z0-9]/g, '').slice(0, 14) || 'you';
  let row: Row | null = null;
  let created = false;
  for (let attempt = 0; attempt < 6 && !row; attempt++) {
    const code = attempt === 0 ? base : attempt < 5 ? base.slice(0, 10) + random(4) : random(10);
    try {
      const rows = await sql`
        INSERT INTO waitlist (email, code, referred_by, score, source)
        VALUES (${email}, ${code}, ${referrer ? ref : null}, ${joinedAt}, 'htg')
        ON CONFLICT (email) DO NOTHING
        RETURNING id, code, score
      `;
      if (rows.length) {
        row = { id: Number(rows[0].id), code: String(rows[0].code), score: Number(rows[0].score) };
        created = true;
      } else {
        const [dup] = await sql`SELECT id, code, score FROM waitlist WHERE email = ${email}`;
        if (dup) row = { id: Number(dup.id), code: String(dup.code), score: Number(dup.score) };
        referrer = null;
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === '23505') continue;
      throw err;
    }
  }
  if (row && referrer) {
    await sql`
      UPDATE waitlist SET referrals = referrals + 1, score = score - ${REFERRAL_BOOST_MS}
      WHERE id = ${referrer.id}
    `;
  }
  return { row, created, referredBy: referrer ? ref : null };
}

/** Alerts Jaryd about a started application only if it is still unfinished after the delay; a completed one already sent the full email. */
async function notifyStartedIfAbandoned(sql: Sql, row: Row, email: string, referredBy: string | null) {
  try {
    await sleep(STARTED_ALERT_DELAY_MS);
    const [current] = await sql`SELECT applied_at FROM waitlist WHERE id = ${row.id}`;
    if (!current || current.applied_at) return;
    await notifyStarted({
      id: row.id,
      email,
      position: await positionOf(sql, row.score, row.id),
      count: await countAll(sql),
      referredBy,
    });
  } catch (err) {
    console.error('waitlist started alert error', err);
  }
}

/**
 * The landing page's apply flow posts once per step: `email` creates the row and returns its
 * code; `product`, `revenue`, `phone` and `social` must send that code back to update it, and
 * `complete` on the last step marks the application and emails Jaryd.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.website) return json(400, { error: 'Invalid submission.' });

    const email = String(body.email || '')
      .trim()
      .toLowerCase();
    if (email.length > 254 || !EMAIL_RE.test(email)) {
      return json(400, { error: 'Enter a valid email address.' });
    }
    const step = String(body.step || 'email');

    const sql = db();
    const ip =
      (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    const [{ hits }] = await sql`
      INSERT INTO waitlist_rate (ip, hits, window_start) VALUES (${ip}, 1, now())
      ON CONFLICT (ip) DO UPDATE SET
        hits = CASE WHEN waitlist_rate.window_start < now() - interval '1 minute' THEN 1 ELSE waitlist_rate.hits + 1 END,
        window_start = CASE WHEN waitlist_rate.window_start < now() - interval '1 minute' THEN now() ELSE waitlist_rate.window_start END
      RETURNING hits
    `;
    if (Number(hits) > RATE_LIMIT_PER_MINUTE) {
      return json(429, { error: 'Too many attempts. Try again in a minute.' });
    }

    if (step === 'email') {
      const { row, created, referredBy } = await findOrCreate(sql, email, body.ref);
      if (!row) return json(500, { error: 'Could not save your application. Please try again.' });
      if (created) waitUntil(notifyStartedIfAbandoned(sql, row, email, referredBy));
      return json(200, { ok: true, code: row.code });
    }

    const code = cleanCode(body.code);
    const [row] = code
      ? await sql`SELECT id, code, score, applied_at FROM waitlist WHERE email = ${email} AND code = ${code}`
      : [];
    if (!row) return json(400, { error: 'Start again with your email.' });

    let productUrl: string | null = null;
    let band: string | null = null;
    let phone: string | null = null;
    if (step === 'product') {
      productUrl = cleanProduct(body.productUrl);
      if (!productUrl) return json(400, { error: 'Add a link to your product or App Store page.' });
    } else if (step === 'revenue') {
      band = BANDS.includes(String(body.revenueBand)) ? String(body.revenueBand) : null;
      if (!band) return json(400, { error: 'Pick your revenue band.' });
    } else if (step === 'phone') {
      phone = PHONES.includes(String(body.phone)) ? String(body.phone) : null;
      if (!phone) return json(400, { error: 'Pick iOS or Android.' });
    } else if (step !== 'social') {
      return json(400, { error: 'Invalid submission.' });
    }
    const isSocial = step === 'social';
    const social = isSocial ? cleanSocial(body.social, body.socialPlatform) : { url: null, platform: null };

    const [saved] = await sql`
      UPDATE waitlist SET
        product_url = coalesce(${productUrl}, product_url),
        revenue_band = coalesce(${band}, revenue_band),
        phone = coalesce(${phone}, phone),
        social = CASE WHEN ${isSocial} THEN ${social.url} ELSE social END,
        social_platform = CASE WHEN ${isSocial} THEN ${social.platform} ELSE social_platform END,
        source = 'htg'
      WHERE id = ${row.id}
      RETURNING product_url, revenue_band, phone, social, social_platform, referred_by
    `;

    if (body.complete !== true) return json(200, { ok: true, code: row.code });
    if (!saved.product_url || !saved.revenue_band || !saved.phone) {
      return json(400, { error: 'Finish the earlier steps first.' });
    }
    const [{ applied_at: appliedAt }] = await sql`
      UPDATE waitlist SET applied_at = now() WHERE id = ${row.id} RETURNING applied_at
    `;

    const position = await positionOf(sql, Number(row.score), Number(row.id));
    const count = await countAll(sql);
    await notifySignup({
      id: Number(row.id),
      email,
      position,
      count,
      code: String(row.code),
      referredBy: saved.referred_by ? String(saved.referred_by) : null,
      productUrl: String(saved.product_url),
      revenueBand: String(saved.revenue_band),
      phone: String(saved.phone),
      social: saved.social ? String(saved.social) : null,
      socialPlatform: saved.social_platform ? String(saved.social_platform) : null,
      appliedAt: new Date(appliedAt as string | Date).getTime(),
      reapplied: Boolean(row.applied_at),
    });
    if (!row.applied_at) await welcomeSignup(email);

    return json(200, { ok: true, code: row.code, position, count });
  } catch (err) {
    console.error('waitlist error', err);
    return json(500, { error: 'Something went wrong. Please try again.' });
  }
}

export async function GET(req: Request) {
  try {
    const sql = db();
    const code = cleanCode(new URL(req.url).searchParams.get('code'));
    const body: { count: number; position?: number } = { count: await countAll(sql) };
    if (code) {
      const [row] = await sql`SELECT id, score FROM waitlist WHERE code = ${code}`;
      if (row) body.position = await positionOf(sql, Number(row.score), Number(row.id));
    }
    return json(200, body);
  } catch (err) {
    console.error('waitlist error', err);
    return json(500, { error: 'Something went wrong. Please try again.' });
  }
}

