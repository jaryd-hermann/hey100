'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { adminRpc, serverSupabase } from '@/lib/supabaseServer';

const text = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === 'string' && v.trim() ? v.trim() : null;
};

/** Where to land afterwards: the form's `back` field, kept inside /admin. */
function back(form: FormData): string {
  const b = text(form, 'back') ?? '/admin';
  return b.startsWith('/admin') ? b : '/admin';
}

async function run(form: FormData, fn: () => Promise<unknown>) {
  const to = back(form);
  let error: string | null = null;
  try {
    await fn();
  } catch (e) {
    error = e instanceof Error ? e.message : 'failed';
  }
  revalidatePath(to.split('?')[0]);
  const url = new URL(to, 'http://x');
  if (error) url.searchParams.set('error', error);
  else url.searchParams.delete('error');
  redirect(url.pathname + url.search);
}

export async function signOut() {
  const db = await serverSupabase();
  await db.auth.signOut();
  redirect('/admin');
}

export async function resolveReport(form: FormData) {
  await run(form, () =>
    adminRpc('admin_resolve_report', {
      p_report: text(form, 'report'),
      p_action: text(form, 'action'),
      p_note: text(form, 'note'),
    }),
  );
}

export async function setHidden(form: FormData) {
  await run(form, () =>
    adminRpc('admin_set_hidden', {
      p_type: text(form, 'type'),
      p_id: text(form, 'id'),
      p_hidden: text(form, 'hidden') === 'true',
      p_note: text(form, 'note'),
    }),
  );
}

export async function banUser(form: FormData) {
  await run(form, () =>
    adminRpc('admin_ban_user', { p_user: text(form, 'user'), p_note: text(form, 'note') }),
  );
}

export async function unbanUser(form: FormData) {
  await run(form, () =>
    adminRpc('admin_unban_user', { p_user: text(form, 'user'), p_note: text(form, 'note') }),
  );
}

export async function removeFromGroup(form: FormData) {
  await run(form, () =>
    adminRpc('admin_remove_from_group', {
      p_user: text(form, 'user'),
      p_group: text(form, 'group'),
      p_note: text(form, 'note'),
    }),
  );
}

export async function reverifyRevenue(form: FormData) {
  await run(form, () =>
    adminRpc('admin_reverify_revenue', { p_user: text(form, 'user'), p_note: text(form, 'note') }),
  );
}

export async function updateCandidate(form: FormData) {
  await run(form, () =>
    adminRpc('admin_update_candidate', {
      p_candidate: text(form, 'candidate'),
      p_action: text(form, 'action'),
      p_text: text(form, 'text'),
    }),
  );
}

export async function addCandidate(form: FormData) {
  await run(form, () =>
    adminRpc('admin_add_candidate', {
      p_group: text(form, 'group'),
      p_text: text(form, 'text'),
      p_pin: form.get('pin') === 'on',
    }),
  );
}

export async function editQuestion(form: FormData) {
  await run(form, () =>
    adminRpc('admin_edit_question', { p_day: text(form, 'day'), p_text: text(form, 'text') }),
  );
}

export async function applySplit(form: FormData) {
  await run(form, () => adminRpc('admin_apply_split', { p_proposal: text(form, 'proposal') }));
}

export async function runSplits(form: FormData) {
  await run(form, () => adminRpc('admin_run_splits', {}));
}

export async function dismissSplit(form: FormData) {
  await run(form, () => adminRpc('admin_dismiss_split', { p_proposal: text(form, 'proposal') }));
}

export async function upsertBounty(form: FormData) {
  await run(form, () => {
    const dollars = Number(text(form, 'reward'));
    const ends = text(form, 'ends');
    if (!Number.isFinite(dollars) || !ends) throw new Error('bad_bounty');
    return adminRpc('admin_upsert_bounty', {
      p_id: text(form, 'id'),
      p_band: text(form, 'band'),
      p_category: text(form, 'category'),
      p_reward_cents: Math.round(dollars * 100),
      p_slots: Number(text(form, 'slots')),
      p_ends_at: `${ends}T23:59:59Z`,
      p_status: text(form, 'status'),
    });
  });
}

export async function bountyClaim(form: FormData) {
  await run(form, () =>
    adminRpc('admin_bounty_claim', {
      p_claim: text(form, 'claim'),
      p_action: text(form, 'action'),
      p_note: text(form, 'note'),
    }),
  );
}

export async function recordManualPayout(form: FormData) {
  await run(form, () =>
    adminRpc('admin_record_bounty_payout', {
      p_user: text(form, 'user'),
      p_claims: (text(form, 'claims') ?? '').split(',').filter(Boolean),
      p_amount: Number(text(form, 'amount')),
      p_method: 'manual',
      p_transfer: text(form, 'reference'),
      p_error: null,
      p_earnings: (text(form, 'earnings') ?? '').split(',').filter(Boolean),
    }),
  );
}

export async function peekPoolSettings(form: FormData) {
  await run(form, () => {
    const pct = text(form, 'pct');
    const answers = text(form, 'answers');
    const enabled = text(form, 'enabled');
    return adminRpc('admin_peek_pool_settings', {
      p_enabled: enabled === null ? null : enabled === 'true',
      p_pct: pct === null ? null : Number(pct),
      p_answers: answers === null ? null : Number(answers),
    });
  });
}

export async function peekPoolBoost(form: FormData) {
  await run(form, () => {
    const dollars = Number(text(form, 'amount'));
    if (!Number.isFinite(dollars) || dollars <= 0) throw new Error('bad_amount');
    return adminRpc('admin_peek_pool_boost', {
      p_group: text(form, 'group'),
      p_month: text(form, 'month'),
      p_cents: Math.round(dollars * 100),
      p_note: text(form, 'note'),
    });
  });
}

export async function peekPoolClose(form: FormData) {
  await run(form, () => adminRpc('admin_peek_pool_close', { p_month: text(form, 'month') }));
}

export async function replyDm(form: FormData) {
  await run(form, async () => {
    const body = text(form, 'body');
    if (!body) throw new Error('empty');
    await adminRpc('send_dm', { p_thread: text(form, 'thread'), p_body: body });
  });
}
