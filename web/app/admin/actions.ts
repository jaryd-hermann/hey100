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

export async function replyDm(form: FormData) {
  await run(form, async () => {
    const body = text(form, 'body');
    if (!body) throw new Error('empty');
    await adminRpc('send_dm', { p_thread: text(form, 'thread'), p_body: body });
  });
}
