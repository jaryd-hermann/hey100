import { NextResponse } from 'next/server';

import { serviceClient } from '@/lib/questionAgent';
import { SITE } from '@/lib/site';

export const dynamic = 'force-dynamic';

const HOUR = 3600 * 1000;

type Overview = { open_reports: number; oldest_open_report_at: string | null; reports_last_hour: number };

/**
 * Hourly Vercel Cron. Emails NOTIFY_TO when reports came in during the last
 * hour, and nudges at 20h and 23h when one is still open (Apple: act within 24h).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { data, error } = await serviceClient().rpc('admin_overview');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const o = data as Overview;

  const ageH = o.oldest_open_report_at ? (Date.now() - new Date(o.oldest_open_report_at).getTime()) / HOUR : 0;
  const overdue = (ageH >= 20 && ageH < 21) || (ageH >= 23 && ageH < 24);
  if (o.reports_last_hour === 0 && !overdue) return NextResponse.json({ sent: false, ...o });

  const key = process.env.NOTIFY_RESEND_KEY || process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_TO;
  if (!key || !to) return NextResponse.json({ sent: false, error: 'mail_not_configured' }, { status: 500 });

  const subject = overdue
    ? `htg.chat: a report has been open ${Math.floor(ageH)}h`
    : `htg.chat: ${o.reports_last_hour} new report${o.reports_last_hour === 1 ? '' : 's'}`;
  const text = [`Open reports: ${o.open_reports}`, `New in the last hour: ${o.reports_last_hour}`, '', `${SITE}/admin/reports`].join('\n');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `report-alerts/${new Date().toISOString().slice(0, 13)}`,
    },
    body: JSON.stringify({ from: process.env.NOTIFY_FROM || 'htg.chat <onboarding@resend.dev>', to: [to], subject, text }),
  });
  return NextResponse.json({ sent: res.ok, status: res.status });
}
