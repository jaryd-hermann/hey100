/**
 * Drains `app.push_outbox` into OneSignal. Called by pg_net on enqueue and
 * by the minute cron.
 *
 * Auth is the service role key or PUSH_DRAIN_SECRET — never a user JWT.
 */

import { admin, authorized, CORS, drain, inspectNotification, inspectOneSignal, json } from '../_shared/push.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!authorized(req)) return json({ error: 'unauthorized' }, 401);

  const body = (await req.json().catch(() => ({}))) as { inspect?: unknown; notification?: unknown };
  if (typeof body.inspect === 'string') return json(await inspectOneSignal(body.inspect));
  if (typeof body.notification === 'string') return json(await inspectNotification(body.notification));

  try {
    const stats = await drain(admin());
    return json({ ok: true, ...stats });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'drain_failed';
    return json({ error: message }, 500);
  }
});
