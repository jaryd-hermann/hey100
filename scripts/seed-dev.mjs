/**
 * Dummy founders for testing htg.chat end to end against the real database
 * (RLS, gating RPCs, triggers). Every dummy signs in and goes through the same
 * RPCs the app uses, so unlocking, threads, DMs and the ladder behave for real.
 *
 *   npm run seed:dev [-- --me you@example.com]       clean, then seed around you
 *   npm run seed:activity [-- --me you@example.com]  fresh replies + DMs aimed at you
 *   npm run seed:clean                               remove every dummy and their content
 *   npm run seed:review                              App Review account + its own cast (plan §11.4)
 *   npm run seed:review:clean                        remove the review cast (keeps the account)
 *
 * Dummies use @seed.htg.test emails. Groups, past days and TLDR rows the seed
 * creates are recorded in .seed-dev.json so clean can remove them too.
 * Not for production users: run clean before launch (plan §15 cold start).
 *
 * --review uses @review.htg.test dummies and .seed-review.json, so seed:clean
 * never touches the reviewer's groups. The reviewer (REVIEW_EMAIL, default
 * review@htg.chat; password REVIEW_PASSWORD or printed) is verified at $5–10k
 * by fixture: no stored key, so the monthly re-check skips it. It starts on no
 * plan so App Review sees the paywall and buys in the sandbox (--plan pro to
 * skip that for your own testing).
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = {};
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = /^([A-Z0-9_]+)="?([^"\n]*)"?$/.exec(line.trim());
  if (m) env[m[1]] = m[2];
}

const URL_BASE = env.SUPABASE_URL;
const ANON = env.SUPABASE_ANON_KEY;
const SR = env.SUPABASE_SERVICE_ROLE_KEY;
const args = process.argv.slice(2);
const review = args.includes('--review');
const DOMAIN = review ? 'review.htg.test' : 'seed.htg.test';
const MANIFEST = new URL(review ? '../.seed-review.json' : '../.seed-dev.json', import.meta.url);
const REVIEW_EMAIL = env.REVIEW_EMAIL || 'review@htg.chat';

const admin = createClient(URL_BASE, SR, { auth: { persistSession: false } });
const passwordFor = (email) => 'seed-' + createHash('sha256').update(SR + email).digest('hex').slice(0, 24);

const command = args[0] ?? 'seed';
const meEmail = review ? REVIEW_EMAIL : args.includes('--me') ? args[args.indexOf('--me') + 1] : 'jaryd3@built.studio';
const reviewPlan = args.includes('--plan') ? args[args.indexOf('--plan') + 1] : 'none';

const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

/* ---------------------------------------------------------------- */
/* Cast                                                             */
/* ---------------------------------------------------------------- */

// `at`: 0 = your band, 1..3 = bands above. `other`: a different category, for "Other categories".
const CAST = [
  { slug: 'maya', name: 'Maya Chen', bio: 'Ex-PM. Building alone, shipping weekly.', product: ['Notely', 'AI notes for client calls'], x: 'mayabuilds', img: 47, at: 0, frac: 0.4 },
  { slug: 'tom', name: 'Tom Okafor', bio: 'Support lead turned founder. 14 months in.', product: ['Quicker.chat', 'AI replies for small SaaS inboxes'], x: 'tomokafor', img: 12, at: 0, frac: 0.8, plan: 'pro' },
  { slug: 'priya', name: 'Priya Raman', bio: 'Design engineer. Forms that convert.', product: ['Shipfast Forms', 'Forms your users finish'], x: 'priyaships', img: 45, at: 0, frac: 0.15 },
  { slug: 'leo', name: 'Leo Martins', bio: 'Indie dev from Lisbon.', product: ['Pixelpost', 'Schedule posts from screenshots'], x: 'leomakes', img: 13, at: 0, frac: 0.6 },
  { slug: 'sara', name: 'Sara Kim', bio: 'Two kids, one SaaS, zero meetings.', product: ['Tidy Inbox', 'Newsletter triage for busy people'], x: 'sarakim', img: 32, at: 0, frac: 0.08 },
  { slug: 'dev', name: 'Dev Patel', bio: 'Building in public since 2022.', product: ['Launchlog', 'Changelogs people read'], x: 'devpatel', img: 59, at: 0, frac: 0.95 },
  { slug: 'nina', name: 'Nina Rossi', bio: 'Bootstrapped, profitable, tired.', product: ['Cadence', 'Habit coaching over SMS'], img: 44, at: 1, frac: 0.3 },
  { slug: 'omar', name: 'Omar Haddad', bio: 'Second product. First one died.', product: ['Quoteflow', 'Proposals that close'], img: 53, at: 1, frac: 0.7 },
  { slug: 'kenji', name: 'Kenji Sato', bio: 'Churn nerd.', product: ['Retainly', 'Win-back emails on autopilot'], img: 60, at: 2, frac: 0.5, plan: 'pro' },
  { slug: 'elena', name: 'Elena Varga', bio: 'Ex-agency. Now one client: me.', product: ['Brieflab', 'Client briefs in five minutes'], img: 49, at: 2, frac: 0.2 },
  { slug: 'sam', name: 'Sam Rivera', bio: 'Hired my first person last month.', product: ['Stacksync', 'Sync Stripe to your sheets'], img: 15, at: 3, frac: 0.4, plan: 'ultimate' },
  { slug: 'ana', name: 'Ana Costa', bio: 'B2B SaaS, mostly annual plans.', product: ['Seatplan', 'Office desks, booked'], img: 41, at: 1, frac: 0.5, other: true },
  { slug: 'ben', name: 'Ben Walsh', bio: 'Selling picks and shovels.', product: ['Hookdeck Lite', 'Webhooks that never drop'], img: 68, at: 2, frac: 0.6, other: true },
];

const TODAY_ANSWERS = {
  maya: 'Calendar sync. Took three weeks and nobody asked for it. Shipped without it and two people noticed.',
  tom: 'Team seats. Launched single-user only, added seats when the first company asked. Took a weekend.',
  priya: 'Dark mode, honestly. Everyone said they wanted it, no one churned without it.',
  leo: 'Onboarding emails. I wrote them by hand for the first 40 users instead. Best decision I made.',
  dev: 'A settings page. Hard-coded everything for two months and just changed values in the DB.',
  nina: 'Annual billing. Added it at month 6 and it paid for the whole year of ads.',
  omar: 'Integrations. We launched with zero and a Zapier link.',
  kenji: 'Analytics dashboard for customers. A weekly email did 90% of the job.',
  elena: 'Templates. Started with one good one instead of fifty okay ones.',
  sam: 'SSO. Enterprise asked, we said next quarter, they signed anyway.',
  ana: 'Mobile app. The responsive site was enough for two years.',
  ben: 'Self-serve signup. Sold the first 20 by email.',
};

const PAST = [
  ['What did your first $1k month look like?', {
    maya: 'Eleven customers, nine of them from one Reddit comment.',
    tom: 'Three agencies on the top plan. Felt like cheating.',
    leo: 'Mostly annual plans from a launch week discount.',
    dev: '$1,040. I screenshotted it and told nobody.',
  }],
  ['Which channel stopped working for you?', {
    maya: 'Product Hunt. Great day, zero retention.',
    priya: 'Paid Reddit ads. CPC doubled in a month.',
    sara: 'Cold email. Deliverability fell off a cliff.',
    tom: 'Twitter threads. Integrations pages took over.',
  }],
  ['How do you price annual plans?', {
    tom: 'Two months free. Simple and everyone gets it.',
    leo: '20% off, shown as monthly price. Converts better than "2 months free" for me.',
    dev: 'No discount. Annual just means fewer invoices.',
  }],
];

const TLDR = {
  insight: 'This week your group agreed: cut anything a customer has not asked for twice. Hand-written onboarding and hard-coded settings came up more than once.',
  theme: 'Across groups, annual plans priced at "two months free" convert best for products under $5k MRR. Founders above $10k mostly stopped discounting.',
};

/* ---------------------------------------------------------------- */
/* Helpers                                                          */
/* ---------------------------------------------------------------- */

async function seedUsers() {
  const out = [];
  for (let page = 1; ; page++) {
    const { users } = must(await admin.auth.admin.listUsers({ page, perPage: 200 }), 'list users');
    out.push(...users.filter((u) => u.email?.endsWith('@' + DOMAIN)));
    if (users.length < 200) return out;
  }
}

async function findUser(email) {
  for (let page = 1; ; page++) {
    const { users } = must(await admin.auth.admin.listUsers({ page, perPage: 200 }), 'list users');
    const hit = users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (users.length < 200) throw new Error(`No account for ${email}. Sign up in the app first, or pass --me.`);
  }
}

async function signIn(email) {
  const client = createClient(URL_BASE, ANON, { auth: { persistSession: false } });
  must(await client.auth.signInWithPassword({ email, password: passwordFor(email) }), `sign in ${email}`);
  return client;
}

const rpc = async (client, fn, params, what = fn) => must(await client.rpc(fn, params), what);

async function uploadAvatar(userId, img) {
  try {
    const res = await fetch(`https://i.pravatar.cc/512?img=${img}`);
    if (!res.ok) return null;
    const path = `${userId}/seed.jpg`;
    const { error } = await admin.storage.from('avatars').upload(path, await res.arrayBuffer(), { contentType: 'image/jpeg', upsert: true });
    return error ? null : path;
  } catch {
    return null;
  }
}

const daysAgo = (n, hour) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, Math.floor(Math.random() * 60), 0, 0);
  return d.toISOString();
};

/* ---------------------------------------------------------------- */
/* Clean                                                            */
/* ---------------------------------------------------------------- */

async function clean() {
  const users = await seedUsers();
  const ids = users.map((u) => u.id);
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { groups: [], days: [], tldr: [] };
  const theirGroups = [];
  for (let i = 0; i < ids.length; i += 50) {
    const rows = must(await admin.from('memberships').select('group_id').in('user_id', ids.slice(i, i + 50)), 'their groups');
    theirGroups.push(...rows.map((m) => m.group_id));
  }

  if (manifest.tldr.length) must(await admin.from('tldr_items').delete().in('id', manifest.tldr), 'delete tldr');
  // Messages keep a null author when a profile is deleted, so remove them first.
  for (let i = 0; i < ids.length; i += 50) {
    must(await admin.from('messages').delete().in('author_id', ids.slice(i, i + 50)), 'delete messages');
  }
  if (manifest.days.length) must(await admin.from('daily_questions').delete().in('id', manifest.days), 'delete past days');
  // Past days from a run that died before writing the manifest.
  if (theirGroups.length) {
    must(
      await admin.from('daily_questions').delete().eq('source', 'admin').in('text', PAST.map(([text]) => text)).in('group_id', [...new Set(theirGroups)]),
      'delete stray past days',
    );
  }

  for (const id of ids) {
    const { data: files } = await admin.storage.from('avatars').list(id);
    if (files?.length) await admin.storage.from('avatars').remove(files.map((f) => `${id}/${f.name}`));
    must(await admin.auth.admin.deleteUser(id), 'delete user');
  }

  let groups = 0;
  const everyGroup = must(await admin.from('groups').select('id'), 'groups').map((g) => g.id);
  for (const g of new Set(review ? manifest.groups : [...manifest.groups, ...everyGroup])) {
    const { count } = await admin.from('memberships').select('user_id', { count: 'exact', head: true }).eq('group_id', g);
    // A group nobody (left or current) ever belonged to was made by the seed.
    if (!count) {
      must(await admin.from('groups').delete().eq('id', g), 'delete group');
      groups++;
    }
  }
  if (existsSync(MANIFEST)) rmSync(MANIFEST);
  console.log(`Removed ${ids.length} dummy founders, ${groups} seeded groups, ${manifest.days.length} past days, ${manifest.tldr.length} TLDR rows.`);
}

/* ---------------------------------------------------------------- */
/* App Review account (plan §11.4)                                  */
/* ---------------------------------------------------------------- */

async function ensureReviewer({ email = REVIEW_EMAIL, password = env.REVIEW_PASSWORD || passwordFor(email), name = 'Alex Rivera', avatar = 33, product = ['Studiobook', 'Class booking for small yoga studios'] } = {}) {
  let user = await findUser(email).catch(() => null);
  if (!user) {
    user = must(
      await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name, review_fixture: true } }),
      'create reviewer',
    ).user;
  } else {
    must(await admin.auth.admin.updateUserById(user.id, { password, user_metadata: { ...user.user_metadata, review_fixture: true } }), 'reviewer password');
  }
  const now = new Date().toISOString();
  must(
    await admin
      .from('profiles')
      .update({
        name,
        bio: `Solo founder. Building ${product[0]}.`,
        avatar_path: (await uploadAvatar(user.id, avatar)) ?? undefined,
        plan: reviewPlan,
        terms_accepted_at: now,
        ai_consent_at: now,
        access_granted_at: now,
      })
      .eq('id', user.id),
    'reviewer profile',
  );
  must(
    await admin
      .from('products')
      .upsert({ user_id: user.id, name: product[0], one_liner: product[1], url: `https://${product[0].toLowerCase()}.example`, category: 'saas' }, { onConflict: 'user_id' }),
    'reviewer product',
  );
  // No p_secret: nothing to re-check monthly, and the fixture can't drift.
  await rpc(admin, 'admin_record_revenue', { p_user: user.id, p_provider: 'stripe', p_mrr_cents: 720000, p_subscriptions: 96, p_sales_30d_cents: 760000 }, 'reviewer revenue');
  must(await admin.from('revenue_secrets').delete().eq('user_id', user.id), 'reviewer key');

  const client = createClient(URL_BASE, ANON, { auth: { persistSession: false } });
  must(await client.auth.signInWithPassword({ email, password }), 'reviewer sign in');
  await rpc(client, 'place_me', {}, 'reviewer place');
  must(await admin.from('profiles').update({ onboarding_step: 'placed' }).eq('id', user.id), 'reviewer onboarding');
  return { email, password: password === passwordFor(email) ? password : '(from .env.local)' };
}

/* ---------------------------------------------------------------- */
/* Seed                                                             */
/* ---------------------------------------------------------------- */

async function seed() {
  await clean();
  const reviewer = review ? await ensureReviewer() : null;
  // A second account App Review can delete without losing the main one.
  const deleter = review
    ? await ensureReviewer({
        email: env.REVIEW_DELETE_EMAIL || 'review-delete@htg.chat',
        password: env.REVIEW_DELETE_PASSWORD,
        name: 'Sam Okafor',
        avatar: 12,
        product: ['Shiftly', 'Rota planning for small cafes'],
      })
    : null;

  const me = await findUser(meEmail);
  const meProfile = must(await admin.from('profiles').select('timezone').eq('id', me.id).single(), 'your profile');
  const meProduct = must(await admin.from('products').select('category').eq('user_id', me.id).maybeSingle(), 'your product');
  const meRevenue = must(await admin.from('revenue_connections').select('band_id').eq('user_id', me.id).eq('status', 'verified').maybeSingle(), 'your revenue');
  if (!meProduct || !meRevenue) throw new Error(`${meEmail} hasn't finished onboarding (product + verified revenue).`);
  const myGroup = must(await admin.from('memberships').select('group_id').eq('user_id', me.id).eq('is_primary', true).is('left_at', null).maybeSingle(), 'your group');
  if (!myGroup) throw new Error(`${meEmail} isn't placed in a group yet.`);

  const bands = must(await admin.from('bands').select('id, label, min_cents, max_cents, sort').order('sort'), 'bands');
  const myIndex = bands.findIndex((b) => b.id === meRevenue.band_id);
  const category = meProduct.category;
  const otherCategory = category === 'saas' ? 'devtools' : 'saas';
  const groupsBefore = new Set(must(await admin.from('groups').select('id'), 'groups').map((g) => g.id));
  const manifest = { groups: [], days: [], tldr: [] };
  const save = () => writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

  // "Other categories" rows need category groups to exist above you.
  for (const c of CAST.filter((p) => p.other)) {
    const band = bands[myIndex + c.at];
    if (!band) continue;
    const { data: existing } = await admin.from('groups').select('id').eq('band_id', band.id).eq('kind', 'category').eq('category', otherCategory).eq('status', 'active').limit(1);
    if (!existing?.length) {
      must(await admin.from('groups').insert({ band_id: band.id, category: otherCategory, kind: 'category', cohort: 1, timezone: meProfile.timezone }), 'category group');
    }
  }

  const trackGroups = async () => {
    manifest.groups = must(await admin.from('groups').select('id'), 'groups').map((g) => g.id).filter((id) => !groupsBefore.has(id));
    save();
  };
  await trackGroups();

  const people = {};
  for (const c of CAST) {
    const band = bands[myIndex + c.at];
    if (!band) continue;
    const email = `${c.slug}@${DOMAIN}`;
    const user = must(
      await admin.auth.admin.createUser({ email, password: passwordFor(email), email_confirm: true, user_metadata: { full_name: c.name, seed: true } }),
      `create ${c.slug}`,
    ).user;
    const avatar = await uploadAvatar(user.id, c.img);
    must(
      await admin
        .from('profiles')
        .update({
          name: c.name,
          bio: c.bio,
          socials: c.x ? { x: c.x } : {},
          avatar_path: avatar,
          timezone: meProfile.timezone,
          plan: c.plan ?? 'member',
          terms_accepted_at: new Date().toISOString(),
          ai_consent_at: new Date().toISOString(),
          access_granted_at: new Date().toISOString(),
        })
        .eq('id', user.id),
      `profile ${c.slug}`,
    );
    must(
      await admin.from('products').insert({ user_id: user.id, name: c.product[0], one_liner: c.product[1], url: `https://${c.product[0].toLowerCase().replace(/[^a-z]/g, '')}.example`, category: c.other ? otherCategory : category }),
      `product ${c.slug}`,
    );
    const max = band.max_cents ?? band.min_cents * 2;
    const mrr = band.id === 'pre_revenue' ? null : Math.round(band.min_cents + (max - band.min_cents) * c.frac);
    if (band.id === 'pre_revenue') {
      await rpc(admin, 'admin_record_revenue', { p_user: user.id, p_provider: 'github', p_commits_90d: 40, p_github_login: c.slug }, `revenue ${c.slug}`);
    } else {
      await rpc(admin, 'admin_record_revenue', { p_user: user.id, p_provider: 'stripe', p_mrr_cents: mrr, p_subscriptions: Math.max(1, Math.round((mrr ?? 0) / 2900)) }, `revenue ${c.slug}`);
    }
    const client = await signIn(email);
    const placed = await rpc(client, 'place_me', {}, `place ${c.slug}`);
    const state = await rpc(client, 'group_state', { p_group: placed.group_id }, `state ${c.slug}`);
    people[c.slug] = { ...c, id: user.id, client, group: placed.group_id, today: state.today?.id };
    await trackGroups();
  }

  const mates = Object.values(people).filter((p) => p.group === myGroup.group_id);
  const say = (p, fn, params) => rpc(p.client, fn, params, `${p.slug} ${fn}`);

  // Today: everyone but Sara answers, so you can test answer-to-unlock.
  const answers = {};
  for (const p of Object.values(people)) {
    if (p.slug === 'sara' || !TODAY_ANSWERS[p.slug] || !p.today) continue;
    answers[p.slug] = await say(p, 'post_answer', { p_day: p.today, p_body: TODAY_ANSWERS[p.slug] });
  }

  const by = (slug) => people[slug];
  if (answers.maya && by('tom')) {
    const r = await say(by('tom'), 'post_message', { p_group: by('maya').group, p_body: 'Same with us. Which calendar did people ask for first?', p_parent: answers.maya });
    await say(by('maya'), 'post_message', { p_group: by('maya').group, p_body: 'Google, by a mile. Outlook people just forwarded invites.', p_parent: answers.maya });
    await say(by('dev'), 'react', { p_message: r, p_emoji: '🔥' });
  }
  if (by('leo') && by('priya')) {
    await say(by('leo'), 'post_message', { p_group: by('leo').group, p_body: 'Anyone else seeing slower signups this week? Trying to figure out if it is seasonal.' });
    await say(by('priya'), 'post_message', { p_group: by('priya').group, p_body: 'Yes, down ~15%. Thanksgiving week every year for me.' });
  }
  for (const [slug, emoji] of [['tom', '💯'], ['leo', '👍'], ['priya', '🔥'], ['dev', '😂']]) {
    if (by(slug) && answers.maya) await say(by(slug), 'react', { p_message: answers.maya, p_emoji: emoji });
  }
  if (answers.tom) for (const slug of ['maya', 'leo']) if (by(slug)) await say(by(slug), 'react', { p_message: answers.tom, p_emoji: '👍' });
  if (by('omar') && answers.nina) await say(by('omar'), 'post_message', { p_group: by('omar').group, p_body: 'Did annual cannibalise monthly at all?', p_parent: answers.nina });

  // Three past days in your group, answered by dummies only (locked for you until you answer).
  const today = mates[0]?.today
    ? must(await admin.from('daily_questions').select('question_date').eq('id', mates[0].today).single(), 'today').question_date
    : null;
  if (today) {
    for (const [i, [text, said]] of PAST.entries()) {
      const date = new Date(today + 'T12:00:00Z');
      date.setUTCDate(date.getUTCDate() - (i + 1));
      const day = date.toISOString().slice(0, 10);
      const { data: existing } = await admin.from('daily_questions').select('id').eq('group_id', myGroup.group_id).eq('question_date', day).maybeSingle();
      let dayId = existing?.id;
      if (!dayId) {
        dayId = must(await admin.from('daily_questions').insert({ group_id: myGroup.group_id, question_date: day, text, source: 'admin', published_at: daysAgo(i + 1, 8) }).select('id').single(), 'past day').id;
        manifest.days.push(dayId);
        save();
      }
      const rows = Object.entries(said)
        .filter(([slug]) => by(slug)?.group === myGroup.group_id)
        .map(([slug, body], k) => ({ group_id: myGroup.group_id, author_id: by(slug).id, day_question_id: dayId, kind: 'answer', body, created_at: daysAgo(i + 1, 9 + k) }));
      if (rows.length) must(await admin.from('messages').insert(rows), 'past answers');
    }
  }

  // Tomorrow's question queue with votes.
  if (by('maya') && by('leo')) {
    const a = await say(by('maya'), 'submit_question', { p_group: myGroup.group_id, p_text: 'What would you do differently if you started today?' });
    const b = await say(by('leo'), 'submit_question', { p_group: myGroup.group_id, p_text: 'How many hours a week do you actually work on it?' });
    for (const slug of ['tom', 'priya', 'dev']) if (by(slug)) await say(by(slug), 'vote_question', { p_candidate: slug === 'dev' ? b : a });
  }

  // DMs: Tom is an accepted private chat, Sara is a pending request.
  if (by('tom')) {
    const t = await say(by('tom'), 'open_dm', { p_user: me.id });
    await say(by('tom'), 'send_dm', { p_thread: t, p_body: 'Hey! Saw you are building in the same space. Happy to share our onboarding emails if useful.' });
    must(await admin.from('dm_threads').update({ status: 'active' }).eq('id', t), 'accept thread');
    must(await admin.from('dm_participants').update({ accepted_at: new Date().toISOString() }).eq('thread_id', t).eq('user_id', me.id), 'accept participant');
    await say(by('tom'), 'send_dm', { p_thread: t, p_body: 'Also, what are you using for payments?' });
  }
  if (by('sara')) {
    const t = await say(by('sara'), 'open_dm', { p_user: me.id });
    await say(by('sara'), 'send_dm', { p_thread: t, p_body: 'Hi! Would love to swap notes on newsletters sometime.' });
  }

  // TLDR rows for Phase 6 (the TLDR tab doesn't read them yet).
  const weekStart = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const weekEnd = new Date().toISOString().slice(0, 10);
  const tldr = [
    { kind: 'group_insight', period: 'week', group_id: myGroup.group_id, text: TLDR.insight, rank_score: 0.9, answer_count: 5, period_start: weekStart, period_end: weekEnd },
    { kind: 'theme_insight', period: 'week', theme: 'pricing', text: TLDR.theme, rank_score: 0.8, answer_count: 12, period_start: weekStart, period_end: weekEnd },
  ];
  if (answers.tom) tldr.push({ kind: 'top_answer', period: 'week', group_id: myGroup.group_id, message_id: answers.tom, daily_question_id: by('tom').today, text: TODAY_ANSWERS.tom, excerpt: TODAY_ANSWERS.tom.slice(0, 140), rank_score: 0.85, reply_count: 0, period_start: weekStart, period_end: weekEnd });
  for (const row of tldr) {
    manifest.tldr.push(must(await admin.from('tldr_items').insert(row).select('id').single(), 'tldr').id);
    save();
  }

  await trackGroups();

  console.log(`Seeded ${Object.keys(people).length} dummy founders (${mates.length} in your group), ${manifest.groups.length} new groups, ${manifest.days.length} past days.`);
  console.log('Your group: 5 answers today (answer to unlock), threads, reactions, a question queue, 3 locked past days.');
  console.log('DMs: Tom (private, accepted) and Sara (request). Run `npm run seed:activity` for fresh replies.');
  if (reviewer) console.log(`\nApp Review sign-in: ${reviewer.email} / ${reviewer.password} (plan: ${reviewPlan})`);
  if (deleter) console.log(`App Review deletion account: ${deleter.email} / ${deleter.password}`);
}

/* ---------------------------------------------------------------- */
/* Activity                                                         */
/* ---------------------------------------------------------------- */

async function activity() {
  const me = await findUser(meEmail);
  const myGroup = must(await admin.from('memberships').select('group_id').eq('user_id', me.id).eq('is_primary', true).is('left_at', null).single(), 'your group').group_id;
  const mates = (await seedUsers()).filter(Boolean);
  if (!mates.length) throw new Error('No dummies. Run `npm run seed:dev` first.');
  const inGroup = must(await admin.from('memberships').select('user_id').eq('group_id', myGroup).is('left_at', null).in('user_id', mates.map((m) => m.id)), 'mates').map((m) => m.user_id);
  const pick = (n) => mates.filter((m) => inGroup.includes(m.id)).sort(() => Math.random() - 0.5).slice(0, n);
  const [a, b] = pick(2);
  if (!a) throw new Error('No dummies in your group.');

  const ca = await signIn(a.email);
  const state = await rpc(ca, 'group_state', { p_group: myGroup });
  const mine = state.today
    ? must(await admin.from('messages').select('id').eq('author_id', me.id).eq('day_question_id', state.today.id).eq('kind', 'answer').maybeSingle(), 'your answer')
    : null;
  const lines = [];
  if (mine) {
    await rpc(ca, 'post_message', { p_group: myGroup, p_body: 'This is really useful, thanks for sharing. How long did that take you?', p_parent: mine.id });
    await rpc(ca, 'react', { p_message: mine.id, p_emoji: '🔥' });
    lines.push(`${a.user_metadata.full_name} replied to your answer and reacted.`);
  } else {
    lines.push('You haven\u2019t answered today yet, so no reply to your answer.');
  }
  if (b) {
    const cb = await signIn(b.email);
    await rpc(cb, 'post_message', { p_group: myGroup, p_body: 'Quick poll: who is raising prices in January?' });
    lines.push(`${b.user_metadata.full_name} posted in the group.`);
  }
  const t = await rpc(ca, 'open_dm', { p_user: me.id });
  await rpc(ca, 'send_dm', { p_thread: t, p_body: `Ping from ${a.user_metadata.full_name.split(' ')[0]} at ${new Date().toLocaleTimeString()}` });
  lines.push(`${a.user_metadata.full_name} sent you a DM.`);
  console.log(lines.join('\n'));
}

const run = { seed, clean, activity }[command];
if (!run) {
  console.error('Usage: seed-dev.mjs seed|activity|clean [--me email]');
  process.exit(1);
}
run().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
