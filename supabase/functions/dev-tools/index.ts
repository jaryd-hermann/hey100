/**
 * Dev mode (D28): admin-only test data against the real database.
 *
 *   { action: 'status' }
 *   { action: 'seed', usersPerGroup?: number, days?: number, dms?: boolean, target?: 'mine' | 'mine_above' }
 *   { action: 'wipe', batch?: string }            no batch = every seeded user, batch and group
 *   { action: 'trigger', kind: 'reply_to_my_answer' | 'incoming_dm' | 'group_above_answers' | 'group_chatter' | 'weekly_tldr' }
 *
 * Seeded founders are real auth users (@seed.htg.test) who sign in and go
 * through the same RPCs as the app, so gating, unlocks and DMs behave for real.
 * Each run is a batch in dev_seed_batches so it can be wiped on its own.
 */

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

import { userIdFrom } from '../_shared/auth.ts';
import { CORS, env, json } from '../_shared/push.ts';

const DOMAIN = 'seed.htg.test';
const MAX_USERS = 40;

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = Record<string, unknown>;
const must = <T>({ data, error }: { data: T; error: { message: string } | null }, what: string): T => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

/* ---------------------------------------------------------------- */
/* Content                                                          */
/* ---------------------------------------------------------------- */

const FIRST = ['Maya', 'Tom', 'Priya', 'Leo', 'Sara', 'Dev', 'Nina', 'Omar', 'Kenji', 'Elena', 'Sam', 'Ana', 'Ben', 'Zoe', 'Ravi', 'Lena', 'Marco', 'Aisha', 'Jonas', 'Mei', 'Theo', 'Ines', 'Kofi', 'Hana', 'Luca', 'Noor', 'Felix', 'Yara', 'Ivan', 'Chloe', 'Arjun', 'Freya', 'Diego', 'Sofia', 'Malik', 'Ivy', 'Hugo', 'Emma', 'Tariq', 'Lily'];
const LAST = ['Chen', 'Okafor', 'Raman', 'Martins', 'Kim', 'Patel', 'Rossi', 'Haddad', 'Sato', 'Varga', 'Rivera', 'Costa', 'Walsh', 'Novak', 'Iyer', 'Berg', 'Silva', 'Khan', 'Weber', 'Lin', 'Moreau', 'Duarte', 'Mensah', 'Ito', 'Ricci', 'Aziz', 'Brandt', 'Saleh', 'Petrov', 'Dubois'];
const PRODUCTS: [string, string][] = [
  ['Notely', 'AI notes for client calls'], ['Quicker.chat', 'AI replies for small SaaS inboxes'], ['Shipfast Forms', 'Forms your users finish'],
  ['Pixelpost', 'Schedule posts from screenshots'], ['Tidy Inbox', 'Newsletter triage for busy people'], ['Launchlog', 'Changelogs people read'],
  ['Cadence', 'Habit coaching over SMS'], ['Quoteflow', 'Proposals that close'], ['Retainly', 'Win-back emails on autopilot'],
  ['Brieflab', 'Client briefs in five minutes'], ['Stacksync', 'Sync Stripe to your sheets'], ['Seatplan', 'Office desks, booked'],
  ['Hooklite', 'Webhooks that never drop'], ['Pagecraft', 'Landing pages from a tweet'], ['Ledgerly', 'Bookkeeping for solo founders'],
  ['Clipdeck', 'Short clips from long videos'], ['Formula', 'Spreadsheet formulas in plain English'], ['Doorbell', 'Waitlists that convert'],
];
const BIOS = ['Ex-PM. Building alone, shipping weekly.', 'Support lead turned founder.', 'Design engineer.', 'Indie dev from Lisbon.', 'Two kids, one SaaS, zero meetings.', 'Building in public since 2022.', 'Bootstrapped, profitable, tired.', 'Second product. First one died.', 'Churn nerd.', 'Ex-agency. Now one client: me.', 'Hired my first person last month.', 'B2B SaaS, mostly annual plans.'];

const TODAY_LINES = [
  'Talking to five customers a week. Everything else followed from that.',
  'Cut the roadmap in half and shipped the boring half first. Signups went up.',
  'Calendar sync. Took three weeks and nobody asked for it.',
  'Team seats. Launched single-user only, added seats when the first company asked.',
  'Onboarding emails written by hand for the first 40 users. Best decision I made.',
  'Hard-coded every setting for two months and changed values in the DB.',
  'Annual billing at month six paid for a whole year of ads.',
  'Integrations. Launched with zero and a Zapier link.',
  'A weekly email did 90% of what a dashboard would have.',
  'One great template beat fifty okay ones.',
  'Enterprise asked for SSO, we said next quarter, they signed anyway.',
  'Responsive site instead of a native app. Fine for two years.',
  'Sold the first 20 customers by email before building signup.',
  'Raised prices 30% and lost one customer out of 90.',
  'Stopped doing a free plan. Support load dropped by half.',
  'Moved support to a shared inbox with saved replies. 4 hours back a week.',
];

const PAST: { text: string; theme: string; answers: string[] }[] = [
  { text: 'How do you price annual plans?', theme: 'pricing', answers: ['Two months free. Simple and everyone gets it.', '20% off, shown as a monthly price. Converts better than "2 months free" for me.', 'No discount. Annual just means fewer invoices.', 'Annual only for teams. Solo users stay monthly.', 'We tested 15% vs 25%. No difference in conversion, so 15%.'] },
  { text: 'Which channel stopped working for you?', theme: 'channels', answers: ['Product Hunt. Great day, zero retention.', 'Paid Reddit ads. CPC doubled in a month.', 'Cold email. Deliverability fell off a cliff.', 'Twitter threads. Integrations pages took over.', 'Google Ads on brand terms. Competitors bid us up.'] },
  { text: 'What feature did you cut that nobody missed?', theme: 'product', answers: ['Custom themes. Two people used them.', 'The public API. Webhooks covered every real request.', 'Multi-language. 96% of users were on English anyway.', 'A mobile app. Usage was 3%.', 'Folder nesting. Tags were enough.'] },
  { text: 'What actually reduced churn for you?', theme: 'retention', answers: ['A pause button. Half of cancels became pauses.', 'A day-3 email asking what they are stuck on.', 'Annual plans. Obvious but it worked.', 'Calling every churned customer for a month.', 'Fixing onboarding. Most churn was in week one.'] },
  { text: 'Who was your first hire, or who would it be?', theme: 'hiring', answers: ['A part-time support person. Bought back my mornings.', 'A contractor for design. Best $3k I spent.', 'Nobody yet. I automate first, hire second.', 'A developer from my own user base.', 'An ops VA for invoices and admin.'] },
  { text: 'What tool would you never cut?', theme: 'tooling', answers: ['Stripe. Everything else is replaceable.', 'Linear. Keeps me honest about scope.', 'Postmark. Emails just arrive.', 'A plain Notion doc of customer quotes.', 'Cursor. Ships half my code.'] },
  { text: 'How many hours a week do you actually work on it?', theme: 'burnout', answers: ['About 25, around a day job.', '50+, and it is too many.', '30 focused hours. Mornings only.', 'Honestly 15 now. It runs itself mostly.', '40, but only 10 are building.'] },
  { text: 'Where did your last 10 customers come from?', theme: 'channels', answers: ['6 from SEO, 3 referrals, 1 from a podcast.', 'All from the Shopify app store.', 'Word of mouth inside one Slack community.', 'Comparison pages. "X vs Y" posts rank fast.', 'Integrations directory listings.'] },
];

const REPLIES = ['Same with us. How long did that take?', 'This is gold, thanks.', 'Did you see any drop in signups after?', 'Stealing this.', 'What did you use for that?', 'How did customers react?', 'We tried this and it flopped, curious why it worked for you.'];
const CHAT = ['Anyone else seeing slower signups this week?', 'Quick poll: who is raising prices in January?', 'Shipped a big update today, feels good.', 'Has anyone moved off Intercom? What to?', 'Taking Friday off for the first time in months.'];
const REACTIONS = ['❤️', '🤑', '📈', '💯', '🙌', '🔥', '👍'];
const INSIGHTS = [
  'This week your group agreed: cut anything a customer has not asked for twice. Hand-written onboarding came up more than once.',
  'Your group is split on discounts: half give two months free on annual, half refuse to discount at all.',
  'Three of your group found their best customers in one community, not on social.',
];

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const shuffle = <T,>(list: T[]) => [...list].sort(() => Math.random() - 0.5);

async function passwordFor(email: string) {
  const bytes = new TextEncoder().encode(env('SUPABASE_SERVICE_ROLE_KEY') + email);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
  return 'seed-' + hash.slice(0, 24);
}

async function signIn(email: string) {
  const client = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  must(await client.auth.signInWithPassword({ email, password: await passwordFor(email) }), `sign in ${email}`);
  return client;
}

const rpc = async <T = unknown>(client: SupabaseClient, fn: string, params: Row, what = fn) => must(await client.rpc(fn, params), what) as T;

const at = (dayIso: string, hour: number) => {
  const d = new Date(dayIso + 'T00:00:00Z');
  d.setUTCHours(hour, Math.floor(Math.random() * 60));
  return d.toISOString();
};

async function seedUsers() {
  const out: { id: string; email: string; name: string }[] = [];
  for (let page = 1; ; page++) {
    const { users } = must(await admin.auth.admin.listUsers({ page, perPage: 200 }), 'list users');
    for (const u of users) if (u.email?.endsWith('@' + DOMAIN)) out.push({ id: u.id, email: u.email, name: String(u.user_metadata?.full_name ?? 'Founder') });
    if (users.length < 200) return out;
  }
}

/* ---------------------------------------------------------------- */
/* Seed                                                             */
/* ---------------------------------------------------------------- */

type Person = { id: string; email: string; name: string; client: SupabaseClient; group: string; today: string | null; offset: number };

async function seed(meId: string, opts: { usersPerGroup?: number; days?: number; dms?: boolean; target?: string }) {
  const perGroup = Math.max(2, Math.min(20, Math.round(opts.usersPerGroup ?? 8)));
  const days = Math.max(0, Math.min(14, Math.round(opts.days ?? 7)));
  const withAbove = opts.target !== 'mine';
  const now = new Date();
  const batch = `seed_${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}_${Math.random().toString(36).slice(2, 6)}`;
  const tag = batch.slice(-4);

  const profile = must(await admin.from('profiles').select('timezone').eq('id', meId).single(), 'your profile') as Row;
  const product = must(await admin.from('products').select('category').eq('user_id', meId).maybeSingle(), 'your product') as Row | null;
  const revenue = must(await admin.from('revenue_connections').select('band_id').eq('user_id', meId).eq('status', 'verified').maybeSingle(), 'your revenue') as Row | null;
  const membership = must(await admin.from('memberships').select('group_id').eq('user_id', meId).eq('is_primary', true).is('left_at', null).maybeSingle(), 'your group') as Row | null;
  if (!product || !revenue || !membership) throw new Error('Finish onboarding first (product, verified revenue, placed in a group).');
  const myGroup = String(membership.group_id);

  const bands = must(await admin.from('bands').select('id, min_cents, max_cents, sort').order('sort'), 'bands') as { id: string; min_cents: number; max_cents: number | null }[];
  const myIndex = bands.findIndex((b) => b.id === revenue.band_id);
  const category = String(product.category);
  const otherCategory = category === 'saas' ? 'devtools' : 'saas';
  const groupsBefore = new Set((must(await admin.from('groups').select('id'), 'groups') as Row[]).map((g) => String(g.id)));

  // Who to create: your band, then up to 3 bands above, plus two in another category for "Other categories".
  const plan: { offset: number; other: boolean }[] = [];
  for (let i = 0; i < perGroup; i++) plan.push({ offset: 0, other: false });
  if (withAbove) {
    for (let k = 1; k <= 3; k++) {
      if (!bands[myIndex + k]) continue;
      for (let i = 0; i < Math.max(2, Math.round(perGroup / 3)); i++) plan.push({ offset: k, other: false });
    }
    for (const k of [1, 2]) if (bands[myIndex + k]) plan.push({ offset: k, other: true });
  }
  plan.splice(MAX_USERS);

  for (const k of withAbove ? [1, 2] : []) {
    const band = bands[myIndex + k];
    if (!band) continue;
    const { data: existing } = await admin.from('groups').select('id').eq('band_id', band.id).eq('kind', 'category').eq('category', otherCategory).eq('status', 'active').limit(1);
    if (!existing?.length) must(await admin.from('groups').insert({ band_id: band.id, category: otherCategory, kind: 'category', cohort: 1, timezone: profile.timezone }), 'category group');
  }

  const names = shuffle(FIRST);
  const people: Person[] = [];
  const create = async (slot: { offset: number; other: boolean }, i: number) => {
    const band = bands[myIndex + slot.offset];
    const first = names[i % names.length];
    const name = `${first} ${pick(LAST)}`;
    const email = `${first.toLowerCase()}${i}.${tag}@${DOMAIN}`;
    const user = must(await admin.auth.admin.createUser({ email, password: await passwordFor(email), email_confirm: true, user_metadata: { full_name: name, seed: true, seed_batch: batch } }), `create ${email}`).user!;
    let avatar: string | null = null;
    try {
      const res = await fetch(`https://i.pravatar.cc/512?img=${1 + ((i * 7 + tag.charCodeAt(0)) % 70)}`);
      if (res.ok) {
        const path = `${user.id}/seed.jpg`;
        const { error } = await admin.storage.from('avatars').upload(path, await res.arrayBuffer(), { contentType: 'image/jpeg', upsert: true });
        if (!error) avatar = path;
      }
    } catch {
      avatar = null;
    }
    const [productName, oneLiner] = PRODUCTS[i % PRODUCTS.length];
    must(await admin.from('profiles').update({
      name,
      bio: pick(BIOS),
      socials: { x: `${first.toLowerCase()}builds` },
      avatar_path: avatar,
      timezone: profile.timezone,
      plan: slot.offset >= 3 ? 'ultimate' : i % 4 === 1 ? 'pro' : 'member',
      show_exact_mrr: i % 3 === 0,
      terms_accepted_at: new Date().toISOString(),
      ai_consent_at: new Date().toISOString(),
    }).eq('id', user.id), `profile ${email}`);
    must(await admin.from('products').insert({ user_id: user.id, name: productName, one_liner: oneLiner, url: `https://${productName.toLowerCase().replace(/[^a-z]/g, '')}.example`, category: slot.other ? otherCategory : category }), `product ${email}`);
    if (band.id === 'pre_revenue') {
      await rpc(admin, 'admin_record_revenue', { p_user: user.id, p_provider: 'github', p_commits_90d: 40, p_github_login: `${first.toLowerCase()}${tag}` });
    } else {
      const max = band.max_cents ?? band.min_cents * 2;
      const mrr = Math.round(band.min_cents + (max - band.min_cents) * (0.1 + Math.random() * 0.8));
      await rpc(admin, 'admin_record_revenue', { p_user: user.id, p_provider: 'stripe', p_mrr_cents: mrr, p_subscriptions: Math.max(1, Math.round(mrr / 2900)) });
    }
    const client = await signIn(email);
    const placed = await rpc<{ group_id: string }>(client, 'place_me', {}, `place ${email}`);
    const state = await rpc<{ today: { id: string } | null }>(client, 'group_state', { p_group: placed.group_id }, `state ${email}`);
    people.push({ id: user.id, email, name, client, group: placed.group_id, today: state.today?.id ?? null, offset: slot.offset });
  };
  for (let i = 0; i < plan.length; i += 4) await Promise.all(plan.slice(i, i + 4).map((slot, k) => create(slot, i + k)));

  const record: { day_ids: string[]; dm_thread_ids: string[]; tldr: string[]; theme_stats: { theme: string; period_start: string }[]; mine: string[] } = { day_ids: [], dm_thread_ids: [], tldr: [], theme_stats: [], mine: [] };
  const mates = people.filter((p) => p.group === myGroup);
  const say = <T = unknown,>(p: Person, fn: string, params: Row) => rpc<T>(p.client, fn, params, `${p.name} ${fn}`);
  const themed: { message_id: string; theme: string }[] = [];

  // Today: everyone answers except one of your group, so answer-to-unlock is testable.
  const todayAnswers: { id: string; person: Person }[] = [];
  const lines = shuffle(TODAY_LINES);
  for (const [i, p] of people.entries()) {
    if (!p.today || (p.group === myGroup && p === mates[mates.length - 1])) continue;
    const id = await say<string>(p, 'post_answer', { p_day: p.today, p_body: lines[i % lines.length] });
    todayAnswers.push({ id, person: p });
  }
  const todayThemes = new Map<string, string>();
  for (const d of (must(await admin.from('daily_questions').select('id, theme').in('id', [...new Set(people.map((p) => p.today).filter(Boolean))]), 'today themes') as Row[])) {
    todayThemes.set(String(d.id), String(d.theme ?? 'product'));
  }
  for (const a of todayAnswers) themed.push({ message_id: a.id, theme: todayThemes.get(a.person.today!) ?? 'product' });

  // Threads, reactions and chatter in each seeded group.
  for (const a of todayAnswers.slice(0, Math.ceil(todayAnswers.length / 2))) {
    const peers = people.filter((p) => p.group === a.person.group && p !== a.person && todayAnswers.some((x) => x.person === p));
    for (const p of shuffle(peers).slice(0, 2)) {
      await say(p, 'post_message', { p_group: p.group, p_body: pick(REPLIES), p_parent: a.id });
    }
    for (const p of shuffle(peers).slice(0, 3)) await say(p, 'react', { p_message: a.id, p_emoji: pick(REACTIONS) });
  }
  const talkers = mates.filter((p) => todayAnswers.some((x) => x.person === p));
  for (const [i, p] of talkers.slice(0, 3).entries()) await say(p, 'post_message', { p_group: myGroup, p_body: CHAT[i % CHAT.length] });

  // History: past days in your group (and the first group above). You answered every other day.
  const todayRow = mates[0]?.today ? (must(await admin.from('daily_questions').select('question_date').eq('id', mates[0].today).single(), 'today') as Row) : null;
  const aboveGroup = people.find((p) => p.offset === 1 && p.group !== myGroup)?.group;
  if (todayRow && days > 0) {
    const pastGroups = [myGroup, ...(aboveGroup ? [aboveGroup] : [])];
    const questions = shuffle(PAST);
    for (const groupId of pastGroups) {
      const authors = people.filter((p) => p.group === groupId);
      for (let i = 1; i <= days; i++) {
        const date = new Date(String(todayRow.question_date) + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() - i);
        const day = date.toISOString().slice(0, 10);
        const { data: existing } = await admin.from('daily_questions').select('id, theme, text').eq('group_id', groupId).eq('question_date', day).maybeSingle();
        const known = existing ? PAST.find((p) => p.text === existing.text) : null;
        if (existing && !known) continue;
        const q = known ?? questions[(i - 1) % questions.length];
        let dayId = existing?.id as string | undefined;
        const theme = String(existing?.theme ?? q.theme);
        if (!dayId) {
          dayId = (must(await admin.from('daily_questions').insert({ group_id: groupId, question_date: day, text: q.text, theme: q.theme, source: 'admin', published_at: at(day, 8) }).select('id').single(), 'past day') as Row).id as string;
          record.day_ids.push(dayId);
        }
        const speakers = shuffle(authors).slice(0, Math.min(authors.length, 3 + (i % 3)));
        const rows = speakers.map((p, k) => ({ group_id: groupId, author_id: p.id, day_question_id: dayId, kind: 'answer', body: q.answers[k % q.answers.length], created_at: at(day, 9 + k) }));
        if (groupId === myGroup && i % 2 === 0) {
          rows.push({ group_id: groupId, author_id: meId, day_question_id: dayId, kind: 'answer', body: pick(q.answers), created_at: at(day, 15) });
        }
        if (!rows.length) continue;
        const inserted = must(await admin.from('messages').insert(rows).select('id, author_id'), 'past answers') as Row[];
        for (const m of inserted) {
          themed.push({ message_id: String(m.id), theme });
          if (m.author_id === meId) record.mine.push(String(m.id));
        }
        const first = inserted.find((m) => m.author_id !== meId);
        const replier = speakers[1];
        if (first && replier) {
          must(await admin.from('messages').insert({ group_id: groupId, author_id: replier.id, day_question_id: dayId, kind: 'thread_reply', parent_id: first.id, body: pick(REPLIES), created_at: at(day, 18) }), 'past reply');
        }
      }
    }
  }
  if (themed.length) must(await admin.from('message_themes').upsert(themed.map((t) => ({ ...t, confidence: 0.9 })), { onConflict: 'message_id,theme' }), 'themes');

  // Tomorrow's question queue with votes.
  if (mates.length >= 3) {
    const a = await say<string>(mates[0], 'submit_question', { p_group: myGroup, p_text: 'What would you do differently if you started today?' });
    const b = await say<string>(mates[1], 'submit_question', { p_group: myGroup, p_text: 'What is one number you check every morning?' });
    for (const [i, p] of mates.slice(2, 6).entries()) await say(p, 'vote_question', { p_candidate: i % 2 ? b : a });
  }

  // DMs: one accepted conversation and one request.
  if (opts.dms !== false && mates.length >= 2) {
    const [friend, stranger] = mates;
    const t = await say<string>(friend, 'open_dm', { p_user: meId });
    await say(friend, 'send_dm', { p_thread: t, p_body: 'Hey! Saw your answer today, really useful. Happy to share our onboarding emails.' });
    must(await admin.from('dm_threads').update({ status: 'active' }).eq('id', t), 'accept thread');
    must(await admin.from('dm_participants').update({ accepted_at: new Date().toISOString() }).eq('thread_id', t).eq('user_id', meId), 'accept participant');
    await say(friend, 'send_dm', { p_thread: t, p_body: 'Also, what are you using for payments?' });
    const r = await say<string>(stranger, 'open_dm', { p_user: meId });
    await say(stranger, 'send_dm', { p_thread: r, p_body: 'Hi! Would love to swap notes on pricing sometime.' });
    record.dm_thread_ids.push(t, r);
  }

  // TLDR: insights the AI job will write later (plan §8.2 step 3).
  const weekStart = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const weekEnd = new Date().toISOString().slice(0, 10);
  const tldr: Row[] = [
    { kind: 'group_insight', period: 'week', group_id: myGroup, theme: 'product', text: INSIGHTS[0], excerpt: 'From this week\u2019s answers in your group.', rank_score: 0.9, answer_count: themed.length, period_start: weekStart, period_end: weekEnd },
    { kind: 'theme_insight', period: 'week', theme: 'pricing', text: 'Across groups, annual plans priced at "two months free" convert best under $5k MRR. Founders above $10k mostly stopped discounting.', rank_score: 0.8, answer_count: 12, period_start: weekStart, period_end: weekEnd },
    { kind: 'theme_insight', period: 'week', theme: 'channels', text: 'Comparison pages and integration directories are this week\u2019s most-cited channels. Product Hunt keeps coming up as a one-day spike.', rank_score: 0.7, answer_count: 9, period_start: weekStart, period_end: weekEnd },
  ];
  if (aboveGroup) tldr.push({ kind: 'group_insight', period: 'week', group_id: aboveGroup, theme: 'retention', text: 'One band up, founders say a pause button turned half of their cancellations into pauses.', rank_score: 0.75, answer_count: 6, period_start: weekStart, period_end: weekEnd });
  for (const row of tldr) record.tldr.push(String((must(await admin.from('tldr_items').insert(row).select('id').single(), 'tldr') as Row).id));
  for (const [theme, hot] of [['pricing', true], ['channels', true], ['retention', false]] as const) {
    const { data: existing } = await admin.from('theme_stats').select('theme').eq('theme', theme).eq('period_start', weekStart).maybeSingle();
    if (existing) continue;
    must(await admin.from('theme_stats').insert({ theme, period_start: weekStart, period_end: weekEnd, hot, answer_count: themed.filter((t) => t.theme === theme).length, group_count: 2 }), 'theme stats');
    record.theme_stats.push({ theme, period_start: weekStart });
  }

  const groups = (must(await admin.from('groups').select('id'), 'groups') as Row[]).map((g) => String(g.id)).filter((id) => !groupsBefore.has(id));
  const stats = { users: people.length, in_my_group: mates.length, answers_today: todayAnswers.length, days, groups: groups.length, tldr: record.tldr, theme_stats: record.theme_stats, mine: record.mine, target: withAbove ? 'mine_above' : 'mine' };
  must(await admin.from('dev_seed_batches').insert({ id: batch, created_by: meId, user_ids: people.map((p) => p.id), group_ids: groups, day_ids: record.day_ids, dm_thread_ids: record.dm_thread_ids, stats }), 'batch');
  return { batch, stats };
}

/* ---------------------------------------------------------------- */
/* Wipe                                                             */
/* ---------------------------------------------------------------- */

async function removeUsers(ids: string[]) {
  // Messages keep a null author when a profile goes, so remove them first.
  for (let i = 0; i < ids.length; i += 50) must(await admin.from('messages').delete().in('author_id', ids.slice(i, i + 50)), 'delete messages');
  for (const id of ids) {
    const { data: files } = await admin.storage.from('avatars').list(id);
    if (files?.length) await admin.storage.from('avatars').remove(files.map((f) => `${id}/${f.name}`));
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not.*found/i.test(error.message)) throw new Error(`delete user: ${error.message}`);
  }
}

async function removeEmptyGroups(candidates: string[]) {
  let removed = 0;
  // Real pending groups have no memberships (founders wait in app.group_waitlist); only the dev mock goes.
  const pending = new Set(
    (must(await admin.from('groups').select('id').eq('status', 'pending').eq('dev_mock', false), 'pending groups') as Row[]).map((g) => String(g.id)),
  );
  for (const g of new Set(candidates)) {
    if (pending.has(g)) continue;
    const { count } = await admin.from('memberships').select('user_id', { count: 'exact', head: true }).eq('group_id', g);
    if (!count) {
      must(await admin.from('groups').delete().eq('id', g), 'delete group');
      removed++;
    }
  }
  return removed;
}

async function wipeBatch(row: Row) {
  const stats = (row.stats ?? {}) as { tldr?: string[]; theme_stats?: { theme: string; period_start: string }[]; mine?: string[] };
  if (stats.tldr?.length) must(await admin.from('tldr_items').delete().in('id', stats.tldr), 'delete tldr');
  for (const t of stats.theme_stats ?? []) must(await admin.from('theme_stats').delete().eq('theme', t.theme).eq('period_start', t.period_start), 'delete theme stats');
  if (stats.mine?.length) must(await admin.from('messages').delete().in('id', stats.mine), 'delete your seeded answers');
  const dms = (row.dm_thread_ids ?? []) as string[];
  if (dms.length) must(await admin.from('dm_threads').delete().in('id', dms), 'delete dms');
  const userIds = (row.user_ids ?? []) as string[];
  await removeUsers(userIds);
  const days = (row.day_ids ?? []) as string[];
  if (days.length) must(await admin.from('daily_questions').delete().in('id', days), 'delete days');
  const groups = await removeEmptyGroups((row.group_ids ?? []) as string[]);
  must(await admin.from('dev_seed_batches').delete().eq('id', row.id as string), 'delete batch');
  return { users: userIds.length, groups, days: days.length };
}

async function wipe(batch?: string) {
  const rows = must(await (batch ? admin.from('dev_seed_batches').select('*').eq('id', batch) : admin.from('dev_seed_batches').select('*')), 'batches') as Row[];
  const total = { users: 0, groups: 0, days: 0 };
  for (const row of rows) {
    const r = await wipeBatch(row);
    total.users += r.users;
    total.groups += r.groups;
    total.days += r.days;
  }
  if (!batch) {
    // Anything left from the CLI seed or a run that died before it was recorded.
    const stray = await seedUsers();
    await removeUsers(stray.map((u) => u.id));
    total.users += stray.length;
    const all = (must(await admin.from('groups').select('id'), 'groups') as Row[]).map((g) => String(g.id));
    total.groups += await removeEmptyGroups(all);
  }
  return total;
}

/* ---------------------------------------------------------------- */
/* Triggers                                                         */
/* ---------------------------------------------------------------- */

async function seededIn(groupId: string) {
  const users = await seedUsers();
  const ids = new Set(users.map((u) => u.id));
  const members = (must(await admin.from('memberships').select('user_id').eq('group_id', groupId).is('left_at', null), 'members') as Row[]).map((m) => String(m.user_id));
  return shuffle(users.filter((u) => ids.has(u.id) && members.includes(u.id)));
}

async function trigger(meId: string, kind: string) {
  const membership = must(await admin.from('memberships').select('group_id').eq('user_id', meId).eq('is_primary', true).is('left_at', null).maybeSingle(), 'your group') as Row | null;
  if (!membership) throw new Error('You are not in a group yet.');
  const myGroup = String(membership.group_id);

  if (kind === 'reply_to_my_answer') {
    const [mate] = await seededIn(myGroup);
    if (!mate) throw new Error('No seeded founders in your group. Seed first.');
    const client = await signIn(mate.email);
    const state = await rpc<{ today: { id: string } | null }>(client, 'group_state', { p_group: myGroup });
    const mine = state.today ? (must(await admin.from('messages').select('id').eq('author_id', meId).eq('day_question_id', state.today.id).eq('kind', 'answer').maybeSingle(), 'your answer') as Row | null) : null;
    if (!mine) throw new Error('Answer today\u2019s question first.');
    await rpc(client, 'post_message', { p_group: myGroup, p_body: pick(REPLIES), p_parent: mine.id });
    await rpc(client, 'react', { p_message: mine.id, p_emoji: pick(REACTIONS) });
    return `${mate.name} replied to your answer.`;
  }
  if (kind === 'incoming_dm') {
    const [mate] = await seededIn(myGroup);
    if (!mate) throw new Error('No seeded founders in your group. Seed first.');
    const client = await signIn(mate.email);
    const t = await rpc<string>(client, 'open_dm', { p_user: meId });
    await rpc(client, 'send_dm', { p_thread: t, p_body: `Ping from ${mate.name.split(' ')[0]}. ${pick(['Got a sec?', 'Loved your answer today.', 'What are you using for analytics?'])}` });
    return `${mate.name} sent you a DM.`;
  }
  if (kind === 'group_chatter') {
    const [mate] = await seededIn(myGroup);
    if (!mate) throw new Error('No seeded founders in your group. Seed first.');
    const client = await signIn(mate.email);
    const state = await rpc<{ today: { id: string } | null }>(client, 'group_state', { p_group: myGroup });
    const answered = state.today ? (must(await admin.from('messages').select('id').eq('author_id', mate.id).eq('day_question_id', state.today.id).eq('kind', 'answer').maybeSingle(), 'answer') as Row | null) : null;
    if (!answered && state.today) {
      await rpc(client, 'post_answer', { p_day: state.today.id, p_body: pick(TODAY_LINES) });
      return `${mate.name} answered today\u2019s question.`;
    }
    await rpc(client, 'post_message', { p_group: myGroup, p_body: pick(CHAT) });
    return `${mate.name} posted in your group.`;
  }
  if (kind === 'group_above_answers') {
    const users = await seedUsers();
    const memberships = must(await admin.from('memberships').select('user_id, group_id, groups(bands(sort))').is('left_at', null).eq('is_primary', true).in('user_id', users.map((u) => u.id)), 'memberships') as Row[];
    const mine = must(await admin.from('groups').select('bands(sort)').eq('id', myGroup).single(), 'your group') as Row;
    const rank = (g: unknown) => Number((g as { bands?: { sort?: number } } | null)?.bands?.sort ?? -1);
    let posted = 0;
    for (const m of shuffle(memberships)) {
      if (rank(m.groups) <= rank(mine)) continue;
      const u = users.find((x) => x.id === m.user_id)!;
      const client = await signIn(u.email);
      const state = await rpc<{ today: { id: string } | null }>(client, 'group_state', { p_group: m.group_id });
      if (!state.today) continue;
      const done = must(await admin.from('messages').select('id').eq('author_id', u.id).eq('day_question_id', state.today.id).eq('kind', 'answer').maybeSingle(), 'answer');
      if (done) continue;
      await rpc(client, 'post_answer', { p_day: state.today.id, p_body: pick(TODAY_LINES) });
      if (++posted >= 4) break;
    }
    return posted ? `${posted} founders in groups above answered today.` : 'Everyone seeded above you has already answered today.';
  }
  if (kind === 'weekly_tldr') {
    const weekStart = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
    const weekEnd = new Date().toISOString().slice(0, 10);
    const id = String((must(await admin.from('tldr_items').insert({ kind: 'group_insight', period: 'week', group_id: myGroup, theme: pick(['pricing', 'channels', 'retention', 'product']), text: pick(INSIGHTS), excerpt: 'Fresh from this week\u2019s answers.', rank_score: 1, answer_count: 8, period_start: weekStart, period_end: weekEnd }).select('id').single(), 'tldr') as Row).id);
    const latest = must(await admin.from('dev_seed_batches').select('id, stats').order('created_at', { ascending: false }).limit(1).maybeSingle(), 'batch') as Row | null;
    if (latest) {
      const stats = (latest.stats ?? {}) as { tldr?: string[] };
      must(await admin.from('dev_seed_batches').update({ stats: { ...stats, tldr: [...(stats.tldr ?? []), id] } }).eq('id', latest.id as string), 'batch');
    }
    return 'A new weekly insight is at the top of TLDR.';
  }
  throw new Error('unknown_trigger');
}

/* ---------------------------------------------------------------- */

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const meId = await userIdFrom(req);
  if (!meId) return json({ error: 'auth' }, 401);
  const me = must(await admin.from('profiles').select('is_admin').eq('id', meId).maybeSingle(), 'profile') as Row | null;
  if (!me?.is_admin) return json({ error: 'forbidden' }, 403);

  try {
    const body = (await req.json().catch(() => ({}))) as Row;
    switch (body.action) {
      case 'status': {
        const batches = must(await admin.from('dev_seed_batches').select('id, created_at, user_ids, group_ids, day_ids, stats').order('created_at', { ascending: false }), 'batches') as Row[];
        return json({
          batches: batches.map((b) => ({ id: b.id, created_at: b.created_at, users: (b.user_ids as string[]).length, groups: (b.group_ids as string[]).length, days: (b.day_ids as string[]).length, stats: b.stats })),
          stray_users: (await seedUsers()).filter((u) => !batches.some((b) => (b.user_ids as string[]).includes(u.id))).length,
        });
      }
      case 'seed':
        return json(await seed(meId, body as never));
      case 'wipe':
        return json(await wipe(typeof body.batch === 'string' ? body.batch : undefined));
      case 'trigger':
        return json({ message: await trigger(meId, String(body.kind)) });
      default:
        return json({ error: 'unknown_action' }, 400);
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'failed' }, 500);
  }
});
