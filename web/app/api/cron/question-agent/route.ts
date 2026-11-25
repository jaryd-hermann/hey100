import { NextResponse } from 'next/server';

import { localHour, runForGroup, serviceClient, type GroupRun } from '@/lib/questionAgent';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Groups get candidates from 17:00 local, ahead of the 18:00 queue drop (plan §6.1). */
const FROM_HOUR = 17;
const PARALLEL = 4;

/**
 * Hourly Vercel Cron. Adds AI candidates to tomorrow's queue for every group
 * that is past FROM_HOUR locally and has none yet. `?group=<id>` runs one group
 * now, regardless of the hour.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const db = serviceClient();
  const only = new URL(req.url).searchParams.get('group');

  const { data: due, error } = await db.rpc('admin_agent_groups');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  let ids = ((due ?? []) as (string | { admin_agent_groups: string })[]).map((row) =>
    typeof row === 'string' ? row : row.admin_agent_groups,
  );

  if (only) {
    ids = ids.filter((id) => id === only);
  } else if (ids.length) {
    const { data: groups } = await db.from('groups').select('id, timezone').in('id', ids);
    const tz = new Map((groups ?? []).map((g: { id: string; timezone: string }) => [g.id, g.timezone]));
    ids = ids.filter((id) => localHour(tz.get(id) ?? 'America/New_York') >= FROM_HOUR);
  }

  const results: GroupRun[] = [];
  for (let i = 0; i < ids.length; i += PARALLEL) {
    results.push(...(await Promise.all(ids.slice(i, i + PARALLEL).map((id) => runForGroup(db, id)))));
  }

  return NextResponse.json({
    groups: results.length,
    inserted: results.reduce((n, r) => n + r.inserted, 0),
    errors: results.filter((r) => r.status === 'error'),
  });
}
