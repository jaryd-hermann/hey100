#!/usr/bin/env node
/**
 * Applies supabase/migrations/*.sql to PGlite, then runs smoke checks on the
 * access rules. Catches SQL errors and broken gates before anything reaches
 * the real project.
 *
 *   node scripts/check-migrations.mjs
 */

import { loadSchema } from './lib/schema-db.mjs';

const db = await loadSchema();

/* ---------------------------------------------------------------- */
/* Smoke checks: run as `authenticated` with a JWT sub, like PostgREST */
/* ---------------------------------------------------------------- */

let failures = 0;

async function as(userId, sql) {
  await db.exec(
    `reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${userId ?? ''}', false);`,
  );
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec('reset role;');
  }
}

function check(label, ok) {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures += 1;
}

const one = async (sql) => (await db.query(sql)).rows[0];

// Founder + two members of the $5–10k group + one $25–50k founder.
// Fixtures predate the invite gate; the gate's own checks drop this near the end.
await db.exec(`
  create function public.test_grant_access() returns trigger language plpgsql as $t$
  begin new.access_granted_at := coalesce(new.access_granted_at, now()); return new; end $t$;
  create trigger test_grant_access before insert on public.profiles for each row execute function public.test_grant_access();
`);
const jaryd = (
  await one(`insert into auth.users (email) values ('hermannjaryd@gmail.com') returning id`)
).id;
const tom = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('tom@test.dev', '{"full_name":"Tom"}') returning id`,
  )
).id;
const priya = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('priya@test.dev', '{"full_name":"Priya"}') returning id`,
  )
).id;
const kenji = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('kenji@test.dev', '{"full_name":"Kenji"}') returning id`,
  )
).id;

check(
  'founder flagged official + admin',
  (await one(`select is_official and is_admin as ok from profiles where id = '${jaryd}'`)).ok,
);
check(
  'every user gets an invite code',
  Number((await one(`select count(*) as n from invite_codes`)).n) === 4,
);
// Welcome DMs land 3 minutes after sign-up (D46); deliver them now.
await db.exec(`update app.pending_welcomes set due_at = now(); select app.deliver_due_welcomes();`);
const welcome = (
  await db.query(
    `select m.body from dm_messages m join dm_threads t on t.id = m.thread_id where t.is_official and (t.user_a = '${tom}' or t.user_b = '${tom}') order by m.created_at`,
  )
).rows.map((r) => r.body);
check('new users get the Jaryd thread with 3 welcome messages', welcome.length === 3);
check(
  'welcome messages arrive in order',
  welcome[0]?.startsWith('Yoo!') &&
    welcome[1]?.startsWith('This is a direct line') &&
    welcome[2]?.startsWith('Two tips'),
);

await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${tom}', 'stripe', 'verified', 'b5_10k', 840000, now()),
    ('${priya}', 'stripe', 'verified', 'b5_10k', 530000, now()),
    ('${kenji}', 'revenuecat', 'verified', 'b25_50k', 3100000, now());
  update profiles set plan = 'member' where id in ('${tom}', '${priya}');
  update profiles set plan = 'pro' where id = '${kenji}';
`);

const g5 = (await one(`insert into groups (band_id) values ('b5_10k') returning id`)).id;
const g25 = (await one(`insert into groups (band_id) values ('b25_50k') returning id`)).id;
await db.exec(`
  insert into memberships (user_id, group_id, is_primary) values
    ('${tom}', '${g5}', true), ('${priya}', '${g5}', true), ('${kenji}', '${g25}', true);
`);
const q5 = (
  await one(
    `insert into daily_questions (group_id, question_date, text, source) values ('${g5}', app.group_today('${g5}'), 'What channel did you stop doing?', 'bank') returning id`,
  )
).id;
const q25 = (
  await one(
    `insert into daily_questions (group_id, question_date, text, source) values ('${g25}', app.group_today('${g25}'), 'What is your churn this month?', 'bank') returning id`,
  )
).id;
await db.exec(`
  insert into messages (group_id, author_id, day_question_id, kind, body) values
    ('${g5}', '${priya}', '${q5}', 'answer', 'Weekly newsletter.'),
    ('${g25}', '${kenji}', '${q25}', 'answer', '3.1%. Added a pause option.');
`);

check(
  'group label reads "$5–10k · All"',
  (await one(`select app.group_label('${g5}') as l`)).l === '$5–10k · All',
);
check(
  "unanswered member sees 0 of today's answers",
  (await as(tom, `select id from messages where group_id = '${g5}'`)).length === 0,
);
check(
  'member cannot see a group above without answering',
  (await as(priya, `select id from messages where group_id = '${g25}'`)).length === 0,
);

await db.exec(
  `insert into messages (group_id, author_id, day_question_id, kind, body) values ('${g5}', '${tom}', '${q5}', 'answer', 'Paid Reddit ads.')`,
);
check(
  'answering unlocks today (2 answers visible)',
  (await as(tom, `select id from messages where group_id = '${g5}'`)).length === 2,
);
check(
  'Member plan cannot read a higher group even after answering',
  (await as(tom, `select id from messages where group_id = '${g25}'`)).length === 0,
);

await db.exec(`update profiles set plan = 'pro' where id = '${tom}'`);
check(
  'Pro without a peek still sees nothing above',
  (await as(tom, `select id from messages where group_id = '${g25}'`)).length === 0,
);
check(
  'Pro is 2 bands below $25–50k (in range)',
  Number((await one(`select app.bands_above('${tom}', '${g25}') as n`)).n) === 2,
);
await db.exec(
  `insert into peeks (user_id, group_id, question_date, source) values ('${tom}', '${g25}', app.group_today('${g25}'), 'weekly')`,
);
check(
  'Pro with a peek reads today above',
  (await as(tom, `select id from messages where group_id = '${g25}'`)).length === 1,
);
const tomLadder = (await as(tom, `select public.my_ladder() as l`))[0].l;
const ladderRow = [...tomLadder.own, ...tomLadder.others].find((r) => r.group_id === g25);
check(
  "the ladder lists a group above with today's question and peek state",
  ladderRow?.state === 'peeked_today' && ladderRow.question === 'What is your churn this month?',
);
check(
  'bands above with no founders show as locked placeholders',
  tomLadder.own.some(
    (r) => r.group_id === null && r.state === 'empty' && r.label.startsWith('$10–25k'),
  ),
);
const kenjiLadder = (await as(kenji, `select public.my_ladder() as l`))[0].l;
check(
  'the ladder never lists your own or lower groups',
  ![...kenjiLadder.own, ...kenjiLadder.others].some((r) => r.group_id === g5 || r.group_id === g25),
);
check(
  'higher group never reads a lower group',
  (await as(kenji, `select id from messages where group_id = '${g5}'`)).length === 0,
);

await db.exec(`update profiles set plan = 'none' where id = '${tom}'`);
check(
  'lapsed plan sees only their own messages',
  (await as(tom, `select id from messages where group_id = '${g5}'`)).length === 1,
);
await db.exec(`update profiles set plan = 'pro' where id = '${tom}'`);

check(
  'profile_cards hides exact MRR by default',
  (await as(priya, `select exact_mrr_cents from profile_cards where id = '${tom}'`))[0]
    ?.exact_mrr_cents == null,
);
check(
  "nobody reads another user's revenue row",
  (await as(priya, `select * from revenue_connections where user_id = '${tom}'`)).length === 0,
);
check(
  'revenue_secrets is closed to clients',
  await as(tom, `select * from revenue_secrets`).then(
    () => false,
    () => true,
  ),
);
check(
  'can_dm within a shared group',
  (await one(`select app.can_dm('${tom}', '${priya}') as ok`)).ok,
);
check(
  'cannot DM someone in a group above',
  !(await one(`select app.can_dm('${tom}', '${kenji}') as ok`)).ok,
);
check(
  'anyone can DM the official account',
  (await one(`select app.can_dm('${kenji}', '${jaryd}') as ok`)).ok,
);
await db.exec(`insert into user_blocks (blocker_id, blocked_id) values ('${priya}', '${tom}')`);
check(
  'a block stops DMs both ways',
  !(await one(`select app.can_dm('${tom}', '${priya}') as ok`)).ok,
);

const meRow = (await as(tom, `select public.me() as me`))[0].me;
check(
  'me() returns band, plan and primary group',
  meRow.band_id === 'b5_10k' && meRow.plan === 'pro' && meRow.primary_group_id === g5,
);
check('me() counts the weekly peek', meRow.entitlements.weekly_peeks_used === 1);

const stats = (await as(tom, `select * from group_stats where group_id = '${g5}'`))[0];
check(
  'group_stats uses band midpoints under 5 members',
  Number(stats.combined_mrr_cents) === 1500000 && stats.answers_today === 2,
);

// Onboarding: a new founder saves a product, accepts terms + AI consent, verifies, gets placed.
const ana = (await one(`insert into auth.users (email) values ('ana@test.dev') returning id`)).id;
const lee = (await one(`insert into auth.users (email) values ('lee@test.dev') returning id`)).id;
await as(
  ana,
  `insert into products (user_id, name, one_liner, url, category) values ('${ana}', 'Tally', 'Habit tracker', 'https://tally.app', 'mobile')`,
);
await as(ana, `select public.accept_terms()`);
await as(ana, `select public.set_ai_consent(true)`);
const notVerified = await as(ana, `select public.place_me()`).then(
  () => null,
  (error) => error.message,
);
check('place_me refuses unverified revenue', notVerified === 'revenue_unverified');
await db.exec(
  `insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values ('${ana}', 'revenuecat', 'verified', 'b5_10k', 610000, now())`,
);
const placed = (await as(ana, `select public.place_me() as s`))[0].s;
check(
  'place_me joins the existing band group',
  placed.group_id === g5 && placed.member_count === 3,
);
check(
  'placement summary lists bands above, highest first',
  placed.above.length > 0 && placed.above[placed.above.length - 1].band_id === 'b10_25k',
);
const above25 = placed.above.find((b) => b.band_id === 'b25_50k');
check(
  'the ladder counts founders above and keeps small groups on midpoints',
  above25.founders >= 1 &&
    above25.combined_mrr_cents ===
      Number(
        (
          await one(
            `select coalesce(sum(s.combined_mrr_cents), 0) as n from group_stats s join groups g on g.id = s.group_id where g.band_id = 'b25_50k'`,
          )
        ).n,
      ),
);
check(
  'founders_above counts every founder in higher bands',
  placed.founders_above ===
    Number(
      (
        await one(
          `select count(*) as n from memberships m join groups g on g.id = m.group_id join bands b on b.id = g.band_id where m.left_at is null and m.is_primary and b.sort > 3`,
        )
      ).n,
    ),
);
check(
  'the ladder shows at most the 3 bands directly above',
  placed.above.length <= 3 &&
    placed.above.every((b) => ['b10_25k', 'b25_50k', 'b50k_plus'].includes(b.band_id)),
);
const othersMidpoints = Number(
  (
    await one(
      `select coalesce(sum(b.midpoint_cents), 0) as n from memberships m join revenue_connections rc on rc.user_id = m.user_id join bands b on b.id = rc.band_id where m.group_id = '${g5}' and m.left_at is null and m.user_id <> '${ana}'`,
    )
  ).n,
);
check(
  'a small group total counts your real MRR plus midpoints for others',
  placed.combined_mrr_estimated === true && placed.combined_mrr_cents === 610000 + othersMidpoints,
);
check(
  'placement stamps onboarded_at + primary category',
  (
    await one(
      `select onboarded_at is not null and primary_category = 'mobile' as ok from profiles where id = '${ana}'`,
    )
  ).ok,
);
check(
  'place_me is idempotent',
  (await as(ana, `select public.place_me() as s`))[0].s.group_id === g5,
);
await as(
  lee,
  `insert into products (user_id, name, one_liner, url, category) values ('${lee}', 'Ledger', 'Books for agencies', 'https://ledger.dev', 'saas')`,
);
await as(lee, `select public.accept_terms()`);
await as(lee, `select public.set_ai_consent(true)`);
await db.exec(
  `insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values ('${lee}', 'stripe', 'verified', 'b50k_plus', 7200000, now())`,
);
const held = (await as(lee, `select public.place_me() as s`))[0].s;
check(
  'first founder in an empty band waits, held in the nearest open group below',
  held.group_id === g25 &&
    held.pending?.status === 'pending' &&
    held.pending.label === '$50k+ · All' &&
    held.pending.waiting_for === 2,
);
const leeWait = (await as(lee, `select public.my_pending_group() as p`))[0].p;
check(
  'the pending group lists who is waiting (no MRR) and the holding group',
  leeWait.waiting.length === 1 &&
    leeWait.waiting[0].id === lee &&
    !('mrr_cents' in leeWait.waiting[0]) &&
    leeWait.holding?.group_id === g25,
);
check(
  'a waiting founder is not a member of the pending group',
  !(await one(`select app.is_member('${lee}', '${held.pending.group_id}') as ok`)).ok,
);
await db.exec(
  `update app.settings set value = '1'::jsonb where key = 'group_open_min_members'; select app.open_ready_groups();`,
);
await db.exec(`update app.settings set value = '3'::jsonb where key = 'group_open_min_members'`);
await as(lee, `select public.leave_group('${g25}')`);
const fresh = (await as(lee, `select public.my_placement() as s`))[0].s;
check(
  'first founder in a band opens its group',
  fresh.label === '$50k+ · All' &&
    fresh.member_count === 1 &&
    fresh.above.length === 0 &&
    fresh.pending == null,
);
check(
  'alone in a group, the total is exactly your MRR',
  fresh.combined_mrr_cents === 7200000 && fresh.combined_mrr_estimated === false,
);
check(
  'cannot insert a product for someone else',
  await as(
    lee,
    `insert into products (user_id, name, one_liner, url, category) values ('${ana}', 'x', 'x', 'https://x.dev', 'ai')`,
  ).then(
    () => false,
    () => true,
  ),
);

// Revenue verification records (service role only).
const sam = (await one(`insert into auth.users (email) values ('sam@test.dev') returning id`)).id;
const asService = async (sql) => {
  await db.exec('set role service_role');
  try {
    return (await db.query(sql)).rows[0];
  } finally {
    await db.exec('reset role');
  }
};
const stripeResult = (
  await asService(
    `select public.admin_record_revenue('${sam}', 'stripe', 1240000, 31, null, null, null, '{"key":"rk_test_x"}') as r`,
  )
).r;
check(
  'Stripe $12.4k MRR maps to $10–25k',
  stripeResult.status === 'verified' && stripeResult.band_id === 'b10_25k',
);
const salesOnly = (
  await asService(
    `select public.admin_record_revenue('${sam}', 'stripe', 0, 0, p_sales_30d_cents => 5000000) as r`,
  )
).r;
check(
  'sales are recorded but never set the band',
  salesOnly.band_id === 'b0_1k' &&
    salesOnly.sales_30d_cents === 5000000 &&
    Number(
      (await one(`select sales_30d_cents as n from revenue_connections where user_id = '${sam}'`))
        .n,
    ) === 5000000,
);
await asService(
  `select public.admin_record_revenue('${sam}', 'stripe', 1240000, 31, null, null, null, '{"key":"rk_test_x"}')`,
);
check(
  'verified key is stored in revenue_secrets',
  Number((await one(`select count(*) as n from revenue_secrets where user_id = '${sam}'`)).n) === 1,
);
const ghLow = (
  await asService(
    `select public.admin_record_revenue('${sam}', 'github', null, null, 2, 'sam') as r`,
  )
).r;
check(
  'GitHub below the commit bar fails',
  ghLow.status === 'failed' && ghLow.error === 'not_enough_commits',
);
check(
  'a failed attempt leaves the verified connection alone',
  (
    await one(
      `select status = 'verified' and provider = 'stripe' and band_id = 'b10_25k' as ok from revenue_connections where user_id = '${sam}'`,
    )
  ).ok,
);
const ghOk = (
  await asService(
    `select public.admin_record_revenue('${sam}', 'github', null, null, 40, 'sam') as r`,
  )
).r;
check('GitHub with commits joins Pre-revenue', ghOk.band_id === 'pre_revenue');
check(
  'clients cannot record revenue',
  await as(sam, `select public.admin_record_revenue('${sam}', 'stripe', 99999999)`).then(
    () => false,
    () => true,
  ),
);

// Plans (service role only).
check(
  'admin_set_plan sets a bought plan',
  (
    await asService(
      `select public.admin_set_plan('${sam}', 'ultimate', now() + interval '30 days') as p`,
    )
  ).p === 'ultimate',
);
check(
  'a lapse clears a bought plan',
  (await asService(`select public.admin_set_plan('${sam}', 'none') as p`)).p === 'none',
);
await asService(`select public.admin_set_plan('${sam}', 'pro', null)`);
check(
  'a lapse keeps a hand-granted plan',
  (await asService(`select public.admin_set_plan('${sam}', 'none') as p`)).p === 'pro',
);
check(
  'clients cannot set their plan',
  await as(sam, `select public.admin_set_plan('${sam}', 'ultimate')`).then(
    () => false,
    () => true,
  ),
);

// Group chat RPCs, in a fresh group so earlier blocks and plan flips don't interfere.
const ben = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('ben@test.dev', '{"full_name":"Ben"}') returning id`,
  )
).id;
const cara = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('cara@test.dev', '{"full_name":"Cara"}') returning id`,
  )
).id;
await db.exec(`update app.pending_welcomes set due_at = now(); select app.deliver_due_welcomes();`);
const outsider = (await one(`insert into auth.users (email) values ('out@test.dev') returning id`))
  .id;
const gc = (await one(`insert into groups (band_id, cohort) values ('b10_25k', 2) returning id`))
  .id;
await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${ben}', 'stripe', 'verified', 'b10_25k', 1500000, now()),
    ('${cara}', 'stripe', 'verified', 'b10_25k', 1800000, now()),
    ('${outsider}', 'stripe', 'verified', 'b10_25k', 1600000, now());
  update profiles set plan = 'member' where id in ('${ben}', '${cara}', '${outsider}');
  insert into memberships (user_id, group_id, is_primary) values ('${ben}', '${gc}', true), ('${cara}', '${gc}', true);
`);
const errorOf = (promise) =>
  promise.then(
    () => null,
    (error) => error.message,
  );

const state = (await as(ben, `select public.group_state('${gc}') as s`))[0].s;
check(
  "group_state publishes today's question from the bank",
  state.today?.text?.length > 0 && state.can_post && !state.answered_today && !state.can_read_today,
);
const dayC = state.today.id;
check(
  'a second group_state reuses the same question',
  (await as(cara, `select public.group_state('${gc}') as s`))[0].s.today.id === dayC,
);

check(
  'chat needs an answer first',
  (await errorOf(as(ben, `select public.post_message('${gc}', 'hi all')`))) === 'answer_first',
);
check(
  'the filter rejects blocked phrases',
  (await errorOf(as(ben, `select public.post_answer('${dayC}', 'kys')`))) === 'blocked_content',
);
check(
  'media must sit in your own folder',
  (await errorOf(
    as(ben, `select public.post_answer('${dayC}', 'x', '[{"path":"${gc}/${cara}/a.jpg"}]')`),
  )) === 'bad_media_path',
);
const benAnswer = (
  await as(
    ben,
    `select public.post_answer('${dayC}', 'Cold email.', '[{"path":"${gc}/${ben}/a.jpg"}]') as id`,
  )
)[0].id;
check(
  'one answer per day',
  (await errorOf(as(ben, `select public.post_answer('${dayC}', 'again')`))) === 'already_answered',
);
check(
  'non-members cannot answer',
  (await errorOf(as(outsider, `select public.post_answer('${dayC}', 'me too')`))) === 'cannot_post',
);
const caraAnswer = (await as(cara, `select public.post_answer('${dayC}', 'SEO.') as id`))[0].id;
await as(ben, `select public.post_message('${gc}', 'Nice one')`);
check(
  'answering unlocks chat + answers',
  (await as(ben, `select id from messages where group_id = '${gc}'`)).length === 3,
);

await as(cara, `select public.post_message('${gc}', 'Which tool?', '[]', '${benAnswer}')`);
const replyPush = await one(
  `select title, url from app.push_outbox where user_id = '${ben}' and event = 'reply'`,
);
check(
  'a thread reply pushes the parent author',
  replyPush?.title === 'Cara replied to you' && replyPush.url.endsWith(`/thread/${benAnswer}`),
);
check(
  'replying to yourself does not push',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${cara}' and event = 'reply'`,
      )
    ).n,
  ) === 0,
);

check(
  'reacting toggles on',
  (await as(ben, `select public.react('${caraAnswer}', '🔥') as on`))[0].on === true,
);
check(
  'a reaction pushes the author',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${cara}' and event = 'reaction'`,
      )
    ).n,
  ) === 1,
);
check(
  'reacting again toggles off',
  (await as(ben, `select public.react('${caraAnswer}', '🔥') as on`))[0].on === false,
);
check(
  'non-members cannot react',
  (await errorOf(as(outsider, `select public.react('${caraAnswer}', '🔥')`))) === 'cannot_react',
);

await as(ben, `select public.edit_message('${benAnswer}', 'Cold email, 40 a day.')`);
check(
  'authors can edit inside the window',
  (
    await one(
      `select body = 'Cold email, 40 a day.' and edited_at is not null as ok from messages where id = '${benAnswer}'`,
    )
  ).ok,
);
check(
  'nobody else can edit',
  (await errorOf(as(cara, `select public.edit_message('${benAnswer}', 'hacked')`))) === 'not_yours',
);
await db.exec(
  `update messages set created_at = now() - interval '20 minutes' where id = '${benAnswer}'`,
);
check(
  'edits close after 15 minutes',
  (await errorOf(as(ben, `select public.edit_message('${benAnswer}', 'late')`))) ===
    'edit_window_closed',
);

check(
  'bookmarking toggles on with a snapshot',
  (await as(cara, `select public.toggle_bookmark('${benAnswer}') as on`))[0].on === true,
);
const deletedPaths = (await as(ben, `select public.delete_message('${benAnswer}') as p`))[0].p;
check(
  'delete returns media paths and empties the body',
  deletedPaths[0] === `${gc}/${ben}/a.jpg` &&
    (
      await one(
        `select body = '' and deleted_at is not null as ok from messages where id = '${benAnswer}'`,
      )
    ).ok,
);
check(
  'deleting your answer keeps the day unlocked',
  (await as(ben, `select public.group_state('${gc}') as s`))[0].s.can_read_today,
);
check(
  'the bookmark snapshot survives the delete',
  (await as(cara, `select snapshot ->> 'body' as b from bookmarks where user_id = '${cara}'`))[0]
    .b === 'Cold email, 40 a day.',
);

const days = (await as(cara, `select public.group_days('${gc}') as d`))[0].d;
check(
  'group_days lists today with counts',
  days.length === 1 && days[0].readable && Number(days[0].answers) === 2,
);
check(
  'outsiders get no days',
  (await as(outsider, `select public.group_days('${gc}') as d`))[0].d.length === 0,
);

const reportId = (
  await as(cara, `select public.report('message', '${caraAnswer}', 'spam') as id`)
)[0].id;
check(
  'reporting resolves the subject and pings admins',
  (await one(`select subject_user_id = '${cara}' as ok from reports where id = '${reportId}'`))
    .ok &&
    Number(
      (
        await one(
          `select count(*) as n from app.push_outbox where user_id = '${jaryd}' and event = 'admin_report'`,
        )
      ).n,
    ) === 1,
);
check(
  'reporting twice reuses the open report',
  (await as(cara, `select public.report('message', '${caraAnswer}', 'spam') as id`))[0].id ===
    reportId,
);
check(
  'reporters see their own reports',
  (await as(cara, `select id from reports`)).length === 1 &&
    (await as(ben, `select id from reports`)).length === 0,
);

await as(ben, `select public.block_user('${cara}')`);
check(
  'blocking files a block signal',
  Number(
    (
      await one(
        `select count(*) as n from reports where target_type = 'block' and reporter_id = '${ben}'`,
      )
    ).n,
  ) === 1,
);
const benAnswer2 = benAnswer;
await db.exec(`update messages set deleted_at = null where id = '${benAnswer}'`);
await as(cara, `select public.post_message('${gc}', 'still here?', '[]', '${benAnswer2}')`);
// D35: answers get threads, chat gets quotes; thread replies show in the group by default.
const benChat = (
  await one(
    `select id from messages where author_id = '${ben}' and kind = 'chat' and group_id = '${gc}' limit 1`,
  )
).id;
check(
  'threads only hang off answers',
  (await errorOf(as(cara, `select public.post_message('${gc}', 'reply', '[]', '${benChat}')`))) ===
    'bad_parent',
);
check(
  'quotes only point at chat messages',
  (await errorOf(
    as(cara, `select public.post_message('${gc}', 'quote', '[]', null, false, '${benAnswer2}')`),
  )) === 'bad_quote',
);
const tr = (
  await as(cara, `select public.post_message('${gc}', 'Agree', '[]', '${benAnswer2}') as id`)
)[0].id;
check(
  'thread replies show in the group chat by default',
  (await one(`select also_in_group from messages where id = '${tr}'`)).also_in_group === true,
);

check(
  'blocked people do not push you',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${ben}' and event = 'reply'`,
      )
    ).n,
  ) === 1,
);
await as(ben, `select public.unblock_user('${cara}')`);
check(
  'unblock removes the block',
  Number((await one(`select count(*) as n from user_blocks where blocker_id = '${ben}'`)).n) === 0,
);

// DMs.
check(
  'only the delayed welcome DMs push before anyone messages',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox o where event in ('dm', 'dm_request') and not exists (select 1 from dm_threads t where t.is_official and o.collapse_id = 'dm:' || t.id)`,
      )
    ).n,
  ) === 0,
);
check(
  'a Member in the same band with no shared group gets the Pro upsell (D54)',
  (await errorOf(as(outsider, `select public.open_dm('${ben}')`))) === 'dm_needs_pro',
);
check(
  'Members cannot start a DM with a founder (D51)',
  (await errorOf(as(ben, `select public.open_dm('${cara}')`))) === 'dm_needs_pro',
);
check(
  'Members can still open the Jaryd DM',
  !!(await as(ben, `select public.open_dm('${jaryd}') as t`))[0].t,
);
await db.exec(`update profiles set plan = 'pro' where id = '${ben}'`);
const dm = (await as(ben, `select public.open_dm('${cara}') as t`))[0].t;
check(
  'opening twice reuses the thread',
  (await as(ben, `select public.open_dm('${cara}') as t`))[0].t === dm,
);
await as(ben, `select public.send_dm('${dm}', 'Loved your SEO answer', '[]', '${caraAnswer}')`);
const caraThreads = (await as(cara, `select public.my_threads() as t`))[0].t;
const caraRow = caraThreads.find((t) => t.id === dm);
check(
  'a first DM lands in Requests with an unread count',
  caraRow?.is_request === true && Number(caraRow.unread) === 1 && caraThreads[0].is_official,
);
check(
  'the request pushes as dm_request',
  (
    await one(
      `select title from app.push_outbox where user_id = '${cara}' and event = 'dm_request'`,
    )
  )?.title === 'Ben wants to message you',
);
check(
  'the quote is a snapshot',
  (await one(`select quote_snapshot ->> 'body' as b from dm_messages where thread_id = '${dm}'`))
    .b === 'SEO.',
);
await as(cara, `select public.send_dm('${dm}', 'Thanks!')`);
check(
  'replying accepts the request',
  (await one(`select status from dm_threads where id = '${dm}'`)).status === 'active' &&
    !(await as(cara, `select public.my_threads() as t`))[0].t.find((t) => t.id === dm).is_request,
);
check(
  'later messages push as dm',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${ben}' and event = 'dm' and collapse_id = 'dm:${dm}'`,
      )
    ).n,
  ) === 1,
);
check(
  'non-participants cannot read the thread',
  (await as(outsider, `select id from dm_messages where thread_id = '${dm}'`)).length === 0,
);
check(
  'DM media must sit in your own folder',
  (await errorOf(
    as(ben, `select public.send_dm('${dm}', 'x', '[{"path":"${dm}/${cara}/a.jpg"}]')`),
  )) === 'bad_media_path',
);
await as(cara, `select public.block_user('${ben}')`);
check(
  'a block stops sending in an existing thread',
  (await errorOf(as(ben, `select public.send_dm('${dm}', 'hello?')`))) === 'cannot_dm',
);
check(
  'blocked threads drop out of the list',
  !(await as(cara, `select public.my_threads() as t`))[0].t.some((t) => t.id === dm),
);
await as(cara, `select public.unblock_user('${ben}')`);

// Your groups: leave, rejoin, other categories, primary category change.
await db.exec(`
  insert into products (user_id, name, category) values ('${ben}', 'Benware', 'saas'), ('${cara}', 'Cara AI', 'saas');
`);
check(
  'the product category is locked once placed',
  (await errorOf(as(ben, `update products set category = 'ai' where user_id = '${ben}'`))) ===
    'use_change_primary_category',
);
await as(ben, `update products set name = 'Benware 2' where user_id = '${ben}'`);
check(
  'other product fields stay editable',
  (await one(`select name from products where user_id = '${ben}'`)).name === 'Benware 2',
);
await as(ben, `update products set category_2 = 'ai' where user_id = '${ben}'`);
check(
  'the second category stays editable once placed',
  (await one(`select category_2 from products where user_id = '${ben}'`)).category_2 === 'ai',
);
await as(ben, `update products set category_2 = 'saas' where user_id = '${ben}'`);
check(
  'a second category equal to the primary is dropped',
  (await one(`select category_2 from products where user_id = '${ben}'`)).category_2 === null,
);
check(
  'profile cards show the second category',
  (
    await as(
      cara,
      `update products set category_2 = 'ai' where user_id = '${cara}' returning category_2`,
    )
  )[0].category_2 === 'ai' &&
    (await as(ben, `select product_category_2 from profile_cards where id = '${cara}'`))[0]
      .product_category_2 === 'ai',
);

const stay = (await as(ben, `select public.change_primary_category('devtools') as r`))[0].r;
check(
  'before a split a category change keeps the group',
  stay.group_id === gc && stay.moved === false && stay.changes_left === 1,
);
check(
  'the change is recorded on product + profile',
  (
    await one(
      `select p.primary_category = 'devtools' and pr.category = 'devtools' as ok from profiles p join products pr on pr.user_id = p.id where p.id = '${ben}'`,
    )
  ).ok,
);

const gAi = (
  await one(
    `insert into groups (band_id, category, kind) values ('b10_25k', 'ai', 'category') returning id`,
  )
).id;
const gMixed = (
  await one(`insert into groups (band_id, kind) values ('b10_25k', 'mixed') returning id`)
).id;
check(
  'joinable groups lists same-band categories',
  (await as(ben, `select public.joinable_groups() as g`))[0].g
    .map((g) => g.group_id)
    .sort()
    .join() === [gAi, gMixed].sort().join(),
);
await as(ben, `select public.join_category_group('${gAi}')`);
check(
  'joining another category adds a second membership',
  (await one(`select count(*) as n from memberships where user_id = '${ben}' and left_at is null`))
    .n == 2 && (await one(`select app.primary_group('${ben}') as g`)).g === gc,
);
check(
  'the band group itself is not joinable',
  (await errorOf(as(outsider, `select public.join_category_group('${gc}')`))) === 'not_joinable',
);
check(
  'groups in another band are not joinable',
  (await errorOf(as(ben, `select public.join_category_group('${g25}')`))) === 'wrong_band',
);

const moved = (await as(cara, `select public.change_primary_category('ai') as r`))[0].r;
check(
  'after a split a category change moves the primary group',
  moved.group_id === gAi && moved.moved === true,
);
check(
  'making the second category primary swaps the two',
  (await one(`select category, category_2 from products where user_id = '${cara}'`)).category_2 ===
    'saas',
);
check(
  'the old group ends as a category_change move',
  (
    await one(
      `select left_reason from memberships where user_id = '${cara}' and group_id = '${gc}'`,
    )
  ).left_reason === 'category_change',
);
check(
  'answered days in the old group stay readable',
  (await as(cara, `select id from messages where group_id = '${gc}' and kind = 'answer'`)).length >
    0,
);
await as(cara, `select public.change_primary_category('ecom')`);
check(
  'a third change in a month is refused',
  (await errorOf(as(cara, `select public.change_primary_category('saas')`))) ===
    'category_change_limit',
);
check(
  'me() counts changes left',
  (await as(cara, `select public.me() as me`))[0].me.entitlements.category_changes_left === 0,
);

await as(ben, `select public.leave_group('${gc}')`);
const benState = (await as(ben, `select public.group_state('${gc}') as s`))[0].s;
check(
  'leaving ends access to the group',
  !benState.is_member && !benState.can_post && !benState.can_read_today,
);
check(
  'a left group is listed for rejoining',
  (await as(ben, `select public.my_groups() as g`))[0].g.some(
    (g) => g.group_id === gc && !g.active && g.can_rejoin && g.is_primary,
  ),
);
check(
  'place_me does not re-place after leaving',
  (await as(ben, `select public.place_me() as s`).then(
    () => true,
    () => true,
  )) &&
    (await one(`select count(*) as n from memberships where user_id = '${ben}' and is_primary`))
      .n == 1,
);
check(
  'leaving twice is refused',
  (await errorOf(as(ben, `select public.leave_group('${gc}')`))) === 'not_a_member',
);
await as(ben, `select public.rejoin_group('${gc}')`);
check(
  'rejoining restores access',
  (await as(ben, `select public.group_state('${gc}') as s`))[0].s.can_post,
);
await db.exec(
  `update memberships set left_at = now(), left_reason = 'removed' where user_id = '${ben}' and group_id = '${gAi}'`,
);
check(
  'people removed by a moderator cannot rejoin',
  (await errorOf(as(ben, `select public.join_category_group('${gAi}')`))) === 'removed',
);

check(
  'profile_activity counts answers',
  Number((await as(cara, `select public.profile_activity('${cara}') as a`))[0].a.answers) >= 1,
);

await db.exec(
  `insert into revenue_secrets (user_id, provider, payload) values ('${outsider}', 'stripe', '{"key":"rk_x"}')`,
);
await as(outsider, `select public.disconnect_revenue()`);
check(
  'disconnect deletes the key and starts the grace window',
  Number(
    (await one(`select count(*) as n from revenue_secrets where user_id = '${outsider}'`)).n,
  ) === 0 &&
    (
      await one(
        `select status = 'disconnected' and grace_until > now() + interval '6 days' as ok from revenue_connections where user_id = '${outsider}'`,
      )
    ).ok &&
    (await one(`select app.user_band('${outsider}') as b`)).b === 'b10_25k',
);
check(
  'disconnecting twice is refused',
  (await errorOf(as(outsider, `select public.disconnect_revenue()`))) === 'not_connected',
);

// Question queue [R7] and rollover (plan §6.3).
const gq = (
  await one(`insert into groups (band_id, timezone) values ('b1_5k', 'UTC') returning id`)
).id;
const [qa, qb, qc] = await Promise.all(
  ['qa', 'qb', 'qc'].map(
    async (n) =>
      (
        await one(
          `insert into auth.users (email, raw_user_meta_data) values ('${n}@test.dev', '{"full_name":"${n.toUpperCase()}"}') returning id`,
        )
      ).id,
  ),
);
await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${qa}', 'stripe', 'verified', 'b1_5k', 200000, now()),
    ('${qb}', 'stripe', 'verified', 'b1_5k', 300000, now()),
    ('${qc}', 'stripe', 'verified', 'b1_5k', 400000, now());
  update profiles set plan = 'member', onboarded_at = now(), timezone = 'Europe/London' where id in ('${qa}', '${qb}', '${qc}');
  insert into memberships (user_id, group_id, is_primary) values ('${qa}', '${gq}', true), ('${qb}', '${gq}', true), ('${qc}', '${gq}', true);
`);
check(
  'the question bank holds ~150 questions',
  Number((await one(`select count(*) as n from question_bank`)).n) >= 140,
);
const candA = (
  await as(
    qa,
    `select public.submit_question('${gq}', '  How do   you price annual plans?  ') as id`,
  )
)[0].id;
check(
  "submitting lands in tomorrow's queue, whitespace tidied",
  (
    await one(
      `select for_date = app.group_today('${gq}') + 1 and text = 'How do you price annual plans?' as ok from question_candidates where id = '${candA}'`,
    )
  ).ok,
);
check(
  'one submission per day',
  (await errorOf(as(qa, `select public.submit_question('${gq}', 'Another one here?')`))) ===
    'already_submitted',
);
check(
  'questions over 140 characters are refused',
  (await errorOf(as(qb, `select public.submit_question('${gq}', '${'x'.repeat(141)}')`))) ===
    'bad_length',
);
check(
  'the filter applies to questions',
  (await errorOf(as(qb, `select public.submit_question('${gq}', 'kys please now')`))) ===
    'blocked_content',
);
check(
  'non-members cannot submit',
  (await errorOf(as(outsider, `select public.submit_question('${gq}', 'Can I ask too?')`))) ===
    'cannot_post',
);
check(
  'your preview lists the questions you asked',
  (await as(qa, `select public.profile_questions('${qa}') as q`))[0].q.some((r) => r.id === candA),
);
check(
  'a group-mate sees your open questions',
  (await as(qb, `select public.profile_questions('${qa}') as q`))[0].q.length === 1,
);
check(
  'an outsider never sees open questions',
  (await as(outsider, `select public.profile_questions('${qa}') as q`))[0].q.length === 0,
);
const candB = (
  await as(qb, `select public.submit_question('${gq}', 'What tool would you never cut?') as id`)
)[0].id;
check(
  'you cannot vote your own question',
  (await errorOf(as(qa, `select public.vote_question('${candA}')`))) === 'own_question',
);
check(
  'voting toggles on',
  (await as(qb, `select public.vote_question('${candA}') as v`))[0].v.voted === true,
);
check(
  'voting again toggles off',
  (await as(qb, `select public.vote_question('${candA}') as v`))[0].v.voted === false,
);
await as(qb, `select public.vote_question('${candA}')`);
await as(qc, `select public.vote_question('${candA}')`);
await as(qa, `select public.vote_question('${candB}')`);
check(
  'non-members cannot vote',
  (await errorOf(as(outsider, `select public.vote_question('${candA}')`))) === 'not_found',
);
const queue = (await as(qc, `select public.question_queue('${gq}') as q`))[0].q;
check(
  'the queue sorts by votes and marks your vote',
  queue.items[0].id === candA &&
    Number(queue.items[0].votes) === 2 &&
    queue.items[0].voted &&
    !queue.items[0].mine &&
    queue.items[0].author_name === 'QA',
);
check(
  'outsiders cannot read the queue',
  (await errorOf(as(outsider, `select public.question_queue('${gq}')`))) === 'not_a_member',
);
await as(qc, `select public.block_user('${qa}')`);
check(
  'blocked authors drop out of your queue',
  !(await as(qc, `select public.question_queue('${gq}') as q`))[0].q.items.some(
    (i) => i.id === candA,
  ),
);
await as(qc, `select public.unblock_user('${qa}')`);

check(
  'clients cannot use the agent surface',
  (await errorOf(as(qa, `select public.admin_agent_context('${gq}')`))) !== null,
);
check(
  'non-admins cannot open the question board',
  (await errorOf(as(qa, `select public.admin_question_board()`))) === 'forbidden',
);
const ctx = (await asService(`select public.admin_agent_context('${gq}') as c`)).c;
check(
  'agent context has members, open candidates and bank picks, no names',
  Number(ctx.member_count) === 3 &&
    ctx.open_candidates.length === 2 &&
    ctx.bank.length > 0 &&
    !JSON.stringify(ctx).includes('QA'),
);
check(
  'the group needs AI candidates',
  (await asService(`select count(*) as n from public.admin_agent_groups() g where g = '${gq}'`))
    .n == 1,
);
const run = (
  await asService(
    `select public.admin_log_ai_run('question_agent', '${gq}', 'claude', 10, 20, 'ok') as id`,
  )
).id;
const added = (
  await asService(
    `select public.admin_add_ai_candidates('${gq}', '${run}', '[{"text":"What is one growth experiment you ran?","theme":"channels","rationale":"fits"},{"text":"kys now please","theme":"product"},{"text":"Hi","theme":"nope"}]') as n`,
  )
).n;
check(
  'AI candidates skip filtered or short items',
  added === 1 &&
    (await asService(`select count(*) as n from public.admin_agent_groups() g where g = '${gq}'`))
      .n == 0,
);
const board = (await as(jaryd, `select public.admin_question_board() as b`))[0].b.find(
  (b) => b.group_id === gq,
);
check(
  'the admin board lists every candidate with votes',
  board.candidates.length === 3 &&
    board.candidates.some((c) => c.source === 'ai' && c.ai_rationale === 'fits'),
);

const advanceDay = async () => {
  await db.exec(
    `update question_candidates set for_date = for_date - 1 where group_id = '${gq}'; update daily_questions set question_date = question_date - 1 where group_id = '${gq}';`,
  );
};
await advanceDay();
await db.exec(`select app.rollover_questions()`);
const won = await one(
  `select dq.text, dq.source, dq.asked_by_user_id from daily_questions dq where dq.group_id = '${gq}' and dq.question_date = app.group_today('${gq}')`,
);
check(
  'the most-voted member question wins rollover',
  won.text === 'How do you price annual plans?' &&
    won.source === 'member' &&
    won.asked_by_user_id === qa,
);
check(
  'losers expire',
  (
    await one(
      `select count(*) filter (where status = 'expired') as e, count(*) filter (where status = 'picked') as p from question_candidates where group_id = '${gq}'`,
    )
  ).e == 2,
);
check(
  'the author is told their question was picked',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${qa}' and event = 'question_picked'`,
      )
    ).n,
  ) === 1,
);
await db.exec(`select app.rollover_questions()`);
check(
  'rollover is idempotent',
  Number((await one(`select count(*) as n from daily_questions where group_id = '${gq}'`)).n) === 1,
);
check(
  "yesterday's queue closes to voting",
  (await errorOf(as(qc, `select public.vote_question('${candB}')`))) === 'voting_closed',
);

// Tomorrow: no votes, so the AI candidate beats an unvoted member question; an admin veto knocks it out.
const memberNoVotes = (
  await as(qb, `select public.submit_question('${gq}', 'How do you plan your week?') as id`)
)[0].id;
await asService(
  `select public.admin_add_ai_candidates('${gq}', '${run}', '[{"text":"What is your activation metric today?","theme":"retention"},{"text":"Which channel would you double down on?","theme":"channels"}]')`,
);
const aiTop = (
  await one(
    `select id from question_candidates where group_id = '${gq}' and source = 'ai' and status = 'open' and ai_rank = 1`,
  )
).id;
await as(jaryd, `select public.admin_update_candidate('${aiTop}', 'veto')`);
check(
  "vetoed candidates leave the members' queue",
  !(await as(qc, `select public.question_queue('${gq}') as q`))[0].q.items.some(
    (i) => i.id === aiTop,
  ),
);
await advanceDay();
await db.exec(
  `update daily_questions set question_date = question_date - 1 where group_id = '${gq}'`,
);
await db.exec(`select app.rollover_questions()`);
const aiWon = await one(
  `select dq.text, dq.source from daily_questions dq where dq.group_id = '${gq}' and dq.question_date = app.group_today('${gq}')`,
);
check(
  'with no votes the next-ranked AI candidate wins',
  aiWon.source === 'ai' && aiWon.text === 'Which channel would you double down on?',
);
check(
  'unvoted member questions do not win by default',
  (await one(`select status from question_candidates where id = '${memberNoVotes}'`)).status ===
    'expired',
);

// A pinned admin candidate beats votes.
await as(qb, `select public.submit_question('${gq}', 'What did you ship this week?')`);
const voted = (
  await one(
    `select id from question_candidates where group_id = '${gq}' and status = 'open' and source = 'member'`,
  )
).id;
await as(qa, `select public.vote_question('${voted}')`);
await as(
  jaryd,
  `select public.admin_add_candidate('${gq}', 'What would you build next with a free month?', true)`,
);
await advanceDay();
await db.exec(
  `update daily_questions set question_date = question_date - 1 where group_id = '${gq}'`,
);
await db.exec(`select app.rollover_questions()`);
check(
  'a pinned admin candidate wins over votes',
  (
    await one(
      `select source from daily_questions where group_id = '${gq}' and question_date = app.group_today('${gq}')`,
    )
  ).source === 'admin',
);
const todayId = (
  await one(
    `select id from daily_questions where group_id = '${gq}' and question_date = app.group_today('${gq}')`,
  )
).id;
await as(
  jaryd,
  `select public.admin_edit_question('${todayId}', 'What would you build with a free month?')`,
);
check(
  'admins can fix a published question',
  (
    await one(
      `select text, edited_at is not null as e from daily_questions where id = '${todayId}'`,
    )
  ).e,
);

// Pushes and timezones.
await db.exec(
  `update profiles set timezone = 'Etc/GMT-' || ((8 - extract(hour from now() at time zone 'UTC')::int + 24) % 24) where id in ('${qa}', '${qb}', '${qc}')`,
);
const hourOk = Number(
  (
    await one(
      `select extract(hour from now() at time zone app.safe_tz(timezone)) as h from profiles where id = '${qa}'`,
    )
  ).h,
);
const drops = Number((await one(`select app.push_question_drops() as n`)).n);
check(
  'the question drop goes to members who have not answered, once',
  hourOk < 8 ||
    hourOk > 11 ||
    (drops >= 3 && Number((await one(`select app.push_question_drops() as n`)).n) === 0),
);
check(
  'bad timezones fall back safely',
  (await one(`select app.safe_tz('Mars/Olympus') as t`)).t === 'America/New_York',
);
await db.exec(
  `update profiles set timezone = 'UTC' where id in ('${qa}', '${qb}', '${qc}'); update groups set timezone = 'Etc/UTC' where id = '${gq}'`,
);
await db.exec(`select app.recompute_group_tz()`);
check(
  'group timezone follows its members',
  (await one(`select timezone from groups where id = '${gq}'`)).timezone === 'UTC',
);

// Moderation (website admin, plan §11.1).
check(
  'non-admins cannot open the reports queue',
  (await errorOf(as(qa, `select public.admin_reports()`))) === 'forbidden',
);
const badAnswer = (
  await as(qa, `select public.post_answer('${todayId}', 'DM me for my course, link in bio') as id`)
)[0].id;
await as(qc, `select public.post_answer('${todayId}', 'Shipped onboarding.')`);
const rep = (
  await as(qb, `select public.report('message', '${badAnswer}', 'spam', 'selling') as id`)
)[0].id;
await as(qc, `select public.report('message', '${badAnswer}', 'spam')`);
const queueRows = (await as(jaryd, `select public.admin_reports() as r`))[0].r;
const row = queueRows.find((r) => r.id === rep);
check(
  'the queue shows the reported content, both people and the pile-on',
  row?.target?.body?.startsWith('DM me') &&
    row.subject.email === 'qa@test.dev' &&
    row.reporter.name === 'QB' &&
    Number(row.same_target) === 2,
);
check(
  'block signals stay out of the reports queue',
  !queueRows.some((r) => r.target_type === 'block'),
);
await as(jaryd, `select public.admin_resolve_report('${rep}', 'hide', 'spam link')`);
check(
  'hiding resolves every open report on that message',
  Number(
    (
      await one(
        `select count(*) as n from reports where target_id = '${badAnswer}' and status = 'actioned' and action = 'hide'`,
      )
    ).n,
  ) === 2,
);
check(
  'hidden messages disappear for everyone else',
  (await as(qc, `select id from messages where id = '${badAnswer}'`)).length === 0 &&
    (await as(qa, `select id from messages where id = '${badAnswer}'`)).length === 1,
);
check(
  'the action is logged',
  (await as(jaryd, `select public.admin_moderation_log() as l`))[0].l.some(
    (l) => l.action === 'hide_message' && l.target_id === badAnswer && l.note === 'spam link',
  ),
);

await as(jaryd, `select public.admin_remove_from_group('${qc}', '${gq}', 'harassment')`);
check(
  'removing ends membership and blocks a rejoin',
  !(await one(`select app.is_member('${qc}', '${gq}') as ok`)).ok &&
    (await errorOf(as(qc, `select public.rejoin_group('${gq}')`))) === 'not_left',
);
check(
  'a removed member is not re-placed',
  (await one(`select count(*) as n from memberships where user_id = '${qc}' and left_at is null`))
    .n == 0 &&
    (await as(qc, `select public.place_me() as s`).then(
      () => true,
      () => true,
    )) &&
    (await one(`select count(*) as n from memberships where user_id = '${qc}' and left_at is null`))
      .n == 0,
);

check(
  'the official account cannot be banned',
  (await errorOf(as(jaryd, `select public.admin_ban_user('${jaryd}')`))) === 'cannot_ban',
);
await as(jaryd, `select public.admin_ban_user('${qb}', 'fake revenue')`);
check(
  'a ban revokes plan, membership, DMs and the profile card',
  (await one(`select app.user_plan('${qb}') as p`)).p === 'none' &&
    !(await one(`select app.is_member('${qb}', '${gq}') as ok`)).ok &&
    !(await one(`select app.can_dm('${qb}', '${jaryd}') as ok`)).ok &&
    (await as(qa, `select id from profile_cards where id = '${qb}'`)).length === 0,
);
await as(jaryd, `select public.admin_unban_user('${qb}')`);
check('unbanning restores access', (await one(`select app.is_member('${qb}', '${gq}') as ok`)).ok);
check(
  'unbanning twice is refused',
  (await errorOf(as(jaryd, `select public.admin_unban_user('${qb}')`))) === 'not_banned',
);

check(
  'block signals rank the most-blocked people',
  (await as(jaryd, `select public.admin_block_signals() as b`))[0].b.length > 0,
);
const found = (await as(jaryd, `select public.admin_users('qa@test') as u`))[0].u;
check(
  'user search finds by email with groups + revenue',
  found.length === 1 &&
    found[0].groups[0].group_id === gq &&
    found[0].revenue.status === 'verified',
);
await as(jaryd, `select public.admin_reverify_revenue('${qa}', 'numbers look off')`);
check(
  'reverify keeps access through a grace window and tells the founder',
  (
    await one(
      `select status = 'disconnected' and grace_until > now() as ok from revenue_connections where user_id = '${qa}'`,
    )
  ).ok &&
    (await one(`select app.user_band('${qa}') as b`)).b === 'b1_5k' &&
    Number(
      (
        await one(
          `select count(*) as n from app.push_outbox where user_id = '${qa}' and event = 'account'`,
        )
      ).n,
    ) === 1,
);
const groupsBoard = (await as(jaryd, `select public.admin_groups() as g`))[0].g;
check(
  'admin_groups lists groups with members and settings',
  groupsBoard.groups.some((g) => g.id === gq && Number(g.member_count) === 2) &&
    groupsBoard.settings.split_min_members === 30,
);
check(
  'admin_overview counts open work',
  Number((await as(jaryd, `select public.admin_overview() as o`))[0].o.users) > 0,
);
check(
  'admin_overview is closed to members',
  (await errorOf(as(qa, `select public.admin_overview()`))) === 'forbidden',
);
await db.exec(
  `set role service_role; select set_config('request.jwt.claim.role', 'service_role', false);`,
);
check(
  'the report-alert cron can read the overview',
  Number((await db.query(`select public.admin_overview() as o`)).rows[0].o.open_reports) >= 0,
);
await db.exec(`reset role; select set_config('request.jwt.claim.role', '', false);`);

// TLDR: one $1–5k group (t1, t2), a $5–10k group above (up), a $0–1k group below (low).
const [t1, t2, up, low] = await Promise.all(
  ['t1', 't2', 'up', 'low'].map(
    async (n) =>
      (
        await one(
          `insert into auth.users (email, raw_user_meta_data) values ('${n}@tldr.dev', '{"full_name":"${n}"}') returning id`,
        )
      ).id,
  ),
);
await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${t1}', 'stripe', 'verified', 'b1_5k', 210000, now()), ('${t2}', 'stripe', 'verified', 'b1_5k', 420000, now()),
    ('${up}', 'stripe', 'verified', 'b5_10k', 777700, now()), ('${low}', 'stripe', 'verified', 'b0_1k', 50000, now());
  update profiles set plan = 'member' where id in ('${t1}', '${t2}', '${up}', '${low}');
`);
const [gt1, gtUp, gtLow] = await Promise.all(
  ['b1_5k', 'b5_10k', 'b0_1k'].map(
    async (b) =>
      (
        await one(
          `insert into groups (band_id, category, kind) values ('${b}', 'games', 'category') returning id`,
        )
      ).id,
  ),
);
await db.exec(
  `insert into memberships (user_id, group_id, is_primary) values ('${t1}', '${gt1}', true), ('${t2}', '${gt1}', true), ('${up}', '${gtUp}', true), ('${low}', '${gtLow}', true)`,
);
const [dt1, dtUp, dtLow] = await Promise.all(
  [gt1, gtUp, gtLow].map(
    async (g) =>
      (
        await one(
          `insert into daily_questions (group_id, question_date, text, source) values ('${g}', app.group_today('${g}'), 'How do you price annual plans?', 'bank') returning id`,
        )
      ).id,
  ),
);
const longAnswer = 'Annual pricing at ten months of monthly. '.repeat(8);
await db.exec(`
  insert into messages (group_id, author_id, day_question_id, kind, body) values
    ('${gt1}', '${t2}', '${dt1}', 'answer', 'Annual is two months free, pricing page defaults to it.'),
    ('${gtUp}', '${up}', '${dtUp}', 'answer', '${longAnswer}'),
    ('${gtLow}', '${low}', '${dtLow}', 'answer', 'Lower band pricing secret.');
`);
const feed1 = (await as(t1, `select public.tldr_feed('week') as f`))[0].f;
check(
  "TLDR never shows your own group's answers before you answer",
  !feed1.answers.some((a) => a.group_id === gt1),
);
check(
  'TLDR shows a group above only as a 140-char teaser',
  feed1.answers.some(
    (a) => a.group_id === gtUp && !a.readable && a.body.length === 140 && a.truncated,
  ),
);
check(
  'TLDR never draws from a group below',
  ![...feed1.answers, ...feed1.questions].some((x) => x.group_id === gtLow),
);
check(
  'TLDR hides exact MRR unless the author opted in',
  feed1.answers.every((a) => a.author.exact_mrr_cents == null),
);
await as(t1, `select public.post_answer('${dt1}', 'Monthly only for now.')`);
const feed2 = (await as(t1, `select public.tldr_feed('all') as f`))[0].f;
check(
  "answering unlocks your group's answers in TLDR",
  feed2.answers.some(
    (a) => a.group_id === gt1 && a.readable && a.body.startsWith('Annual is two months'),
  ),
);
const asked = (await as(t1, `select public.tldr_ask('How should I price annual plans?') as a`))[0]
  .a;
check(
  'Ask cites only readable answers',
  asked.citations.length > 0 &&
    asked.citations.every((c) => c.group_id === gt1) &&
    asked.asks_left === 4,
);
check(
  'Ask suggests peeking a group above with matching answers',
  asked.suggestions.some((s) => s.kind === 'peek' && s.group_id !== gt1 && s.group_id !== gtLow),
);
for (let i = 0; i < 4; i += 1)
  await as(t1, `select public.tldr_ask('pricing ${i}', '${asked.conversation_id}')`);
check(
  'Member asks stop at the monthly limit',
  (await errorOf(as(t1, `select public.tldr_ask('one more')`))) === 'ask_quota',
);
check(
  'nobody else can continue your Ask conversation',
  (await errorOf(as(t2, `select public.tldr_ask('pricing', '${asked.conversation_id}')`))) ===
    'not_found',
);
check(
  'tldr_items stays closed to clients',
  await as(t1, `select * from tldr_items`).then(
    () => false,
    () => true,
  ),
);

await db.exec(`update profiles set plan = 'pro' where id = '${t1}'`);
const dmT = (await as(t1, `select public.open_dm('${t2}') as t`))[0].t;
await db.exec(`update profiles set plan = 'member' where id = '${t1}'`);
const firstDm = (
  await as(t1, `select public.send_dm('${dmT}', 'Loved your pricing answer') as id`)
)[0].id;
await as(t1, `select public.send_dm('${dmT}', 'Following up', p_reply_to => '${firstDm}')`);
check(
  'a DM reply keeps a snapshot of the original',
  (
    await one(
      `select reply_snapshot ->> 'body' as b from dm_messages where reply_to_id = '${firstDm}'`,
    )
  ).b === 'Loved your pricing answer',
);

check(
  'dev mode is closed to members',
  (await errorOf(as(t1, `select public.dev_set_my_plan('ultimate')`))) === 'forbidden',
);
await as(jaryd, `select public.dev_set_my_plan('ultimate')`);
check(
  'admins can simulate a plan',
  (await one(`select plan from profiles where id = '${jaryd}'`)).plan === 'ultimate',
);
check(
  'the mock pending group is admin-only',
  (await errorOf(as(t1, `select public.dev_mock_pending_group(true)`))) === 'forbidden',
);
const mockPending = (await as(jaryd, `select public.dev_mock_pending_group(true) as p`))[0].p;
check(
  'admins can show a mock pending group',
  mockPending?.status === 'pending' &&
    (await as(jaryd, `select public.my_pending_group() as p`))[0].p?.group_id ===
      mockPending.group_id,
);
await db.exec(
  `update app.settings set value = '1'::jsonb where key = 'group_open_min_members'; select app.open_ready_groups();`,
);
await db.exec(`update app.settings set value = '3'::jsonb where key = 'group_open_min_members'`);
check(
  'the sweep never opens the mock pending group',
  (await one(`select status from groups where id = '${mockPending.group_id}'`)).status ===
    'pending',
);
await as(jaryd, `select public.dev_mock_pending_group(false)`);
check(
  'hiding the mock pending group removes it',
  !(await as(jaryd, `select public.my_pending_group() as p`))[0].p &&
    !(await db.query(`select 1 from groups where id = '${mockPending.group_id}'`)).rows.length,
);
check(
  'dev seed batches are closed to clients',
  await as(jaryd, `select * from dev_seed_batches`).then(
    () => false,
    () => true,
  ),
);

// [P1][P2] start_peek + group directory. t1 (member plan, answered) sits below gtUp.
check(
  'a Member with no credits cannot peek',
  (await errorOf(as(t1, `select public.start_peek('${gtUp}')`))) === 'no_peeks',
);
check(
  'the group screen explains why (needs_plan)',
  (await as(t1, `select public.group_state('${gtUp}') as s`))[0].s.peek.state === 'needs_plan',
);
await db.exec(
  `insert into peek_credit_ledger (user_id, delta, reason) values ('${t1}', 1, 'admin')`,
);
const spent = (await as(t1, `select public.start_peek('${gtUp}') as p`))[0].p;
check(
  'a credit buys a peek and is spent once',
  spent.source === 'credit' && spent.peeks_left === 0,
);
check(
  'peeking again the same day is free',
  (await as(t1, `select public.start_peek('${gtUp}') as p`))[0].p.source === 'already',
);
check(
  'a peek unlocks today above',
  (await as(t1, `select id from messages where group_id = '${gtUp}'`)).length === 1,
);
const upState = (await as(t1, `select public.group_state('${gtUp}') as s`))[0].s;
check(
  'group_state counts all-time peeks without naming peekers',
  upState.peeks_total === 1 && upState.today.peeks === 1 && upState.peek.state === 'peeked_today',
);
check(
  'members never get a peek block',
  (await as(t2, `select public.group_state('${gt1}') as s`))[0].s.peek === null,
);
check(
  'nobody peeks their own group',
  (await errorOf(as(t2, `select public.start_peek('${gt1}')`))) === 'already_member',
);
check(
  'nobody peeks a group below',
  (await errorOf(as(up, `select public.start_peek('${gtLow}')`))) === 'not_above',
);
const upDays = (await as(t1, `select public.group_days('${gtUp}') as d`))[0].d;
check(
  'group_days carries peeks, answer power and faces',
  upDays[0].peeks === 1 && Number(upDays[0].power_cents) > 0 && upDays[0].faces.length === 1,
);
const lowSearch = (await as(t1, `select public.group_search('${gtLow}', 'pricing') as r`))[0].r;
check(
  'group search never reaches a group below',
  lowSearch.messages.length === 0 && lowSearch.questions.length === 0,
);
const upSearch = (await as(t1, `select public.group_search('${gtUp}', 'annual') as r`))[0].r;
check(
  'group search finds messages on days you can read',
  upSearch.messages.length === 1 && upSearch.messages[0].author.exact_mrr_cents == null,
);
const t1Ladder = (await as(t1, `select public.my_ladder() as l`))[0].l;
check(
  'ladder rows carry member faces and the shared peek state',
  [...t1Ladder.own, ...t1Ladder.others]
    .filter((r) => r.group_id)
    .every((r) => r.faces.length > 0 && ['needs_plan', 'beyond_plan'].includes(r.state)),
);

// Invite gate: new accounts need DEMOHTG or a member's personal code (D40) before placement.
await db.exec(
  `drop trigger test_grant_access on public.profiles; drop function public.test_grant_access();`,
);
const newbie = (await one(`insert into auth.users (email) values ('newbie@test.dev') returning id`))
  .id;
const demo = (await as(newbie, `select public.invite_code_status(' demohtg ') as s`))[0].s;
check(
  'DEMOHTG is valid and names the official account',
  demo.valid && demo.inviter.id === jaryd && demo.credits === 3,
);
const tomCode = (await one(`select code from invite_codes where user_id = '${tom}'`)).code;
check(
  'personal codes are valid alongside the demo code',
  (await as(newbie, `select public.invite_code_status('${tomCode}') as s`))[0].s.inviter?.id ===
    tom,
);
check(
  'a new account cannot be placed without a code',
  (await errorOf(as(newbie, `select public.place_me()`))) === 'invite_required',
);
check(
  'existing accounts kept access',
  (await one(`select count(*) as n from profiles where access_granted_at is null`)).n == 1,
);
check(
  'a bad code grants nothing',
  (await as(newbie, `select public.redeem_invite('NOPE') as r`))[0].r.reason === 'unknown_code',
);
check(
  'redeeming DEMOHTG opens access',
  (await as(newbie, `select public.redeem_invite('DEMOHTG') as r`))[0].r.status === 'ok' &&
    (await one(`select access_granted_at is not null as ok from profiles where id = '${newbie}'`))
      .ok &&
    (await one(`select inviter_id from invite_redemptions where invitee_id = '${newbie}'`))
      .inviter_id === jaryd,
);
check(
  'placement moves past the invite gate',
  (await errorOf(as(newbie, `select public.place_me()`))) !== 'invite_required',
);

// [PQ] Past questions: your groups + groups above, nothing below; locked days still listed.
const pqCats = (await as(t1, `select public.past_question_categories() as c`))[0].c;
check(
  'past questions offer categories in scope',
  pqCats.length > 0 && pqCats.every((c) => c.questions > 0),
);
const pqAll = [];
for (const cat of pqCats)
  pqAll.push(
    ...(await as(t1, `select public.past_questions('${cat.key}', 'recent', 0, 50) as q`))[0].q,
  );
check('past questions never reach a group below', !pqAll.some((q) => q.group_id === gtLow));
check(
  'past questions list locked days above without opening them',
  pqAll.some((q) => q.group_id === gtUp && q.above > 0),
);
const byPower = (
  await as(t1, `select public.past_questions('${pqCats[0].key}', 'power', 0, 50) as q`)
)[0].q;
check(
  'past questions sort by answer power',
  byPower.every((q, i) => i === 0 || Number(byPower[i - 1].power_cents) >= Number(q.power_cents)),
);

// [Crown] Highest real MRR in a group wears the crown, even when hidden; amounts never leave.
await db.exec(`insert into revenue_connections (user_id, provider, status, mrr_cents) values ('${t1}', 'stripe', 'verified', 200000), ('${t2}', 'stripe', 'verified', 300000)
  on conflict (user_id) do update set status = 'verified', mrr_cents = excluded.mrr_cents;
  update profiles set show_exact_mrr = false where id in ('${t1}', '${t2}')`);
const crowned = (
  await as(t1, `select public.crowned_users(array['${t1}', '${t2}']::uuid[]) as c`)
)[0].c;
check(
  'crown goes to the highest hidden MRR in the group',
  crowned.length === 1 && crowned[0] === t2,
);
const order = (await as(t1, `select public.group_member_order('${gt1}') as o`))[0].o;
check('members are ordered by real MRR', order[0] === t2 && order[1] === t1);
check(
  'a crown only counts in its own group',
  (await as(t1, `select public.crowned_users(array['${t2}']::uuid[], '${gtUp}') as c`))[0].c
    .length === 0,
);
check(
  'member order stays inside the group',
  (await as(low, `select public.group_member_order('${gt1}') as o`))[0].o.length === 0,
);

// [P3] Eavesdrop is Ultimate-only and only upward; stopping always works.
const t1Plan = (await one(`select plan from profiles where id = '${t1}'`)).plan;
await db.exec(`update profiles set plan = 'pro', plan_expires_at = null where id = '${t1}'`);
check(
  'eavesdrop needs Ultimate',
  (await errorOf(as(t1, `select public.set_eavesdrop('${gtUp}', true)`)))?.includes(
    'needs_ultimate',
  ),
);
await db.exec(`update profiles set plan = 'ultimate' where id = '${t1}'`);
check(
  'eavesdrop never reaches a group below',
  (await errorOf(as(t1, `select public.set_eavesdrop('${gtLow}', true)`)))?.includes('not_above'),
);
await as(t1, `select public.set_eavesdrop('${gtUp}', true)`);
check(
  'Ultimate eavesdrops on a group above',
  (await one(`select app.peek_state('${t1}', '${gtUp}') as s`)).s === 'eavesdropping',
);
check(
  'eavesdropped groups list for Chats',
  (await as(t1, `select public.my_eavesdrops() as e`))[0].e.some(
    (e) => e.group_id === gtUp && e.alerts && e.in_tldr,
  ),
);
check(
  'entitlements say Ultimate can eavesdrop',
  (await as(t1, `select public.my_entitlements() as e`))[0].e.can_eavesdrop === true,
);
await as(t1, `select public.update_eavesdrop('${gtUp}', null, false)`);
check(
  '"Add to my Summary" off keeps the group out of eavesdropped TLDR',
  !(
    await one(
      `select bool_or(eavesdropped) as e from app.tldr_days('${t1}', null) where group_id = '${gtUp}'`,
    )
  ).e,
);
const up2 = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('up2@tldr.dev', '{"full_name":"Up Two"}') returning id`,
  )
).id;
await db.exec(`insert into memberships (user_id, group_id, is_primary) values ('${up2}', '${gtUp}', true);
  insert into messages (group_id, author_id, day_question_id, kind, body) values ('${gtUp}', '${up2}', '${dtUp}', 'answer', 'We hired a contractor first.')`);
check(
  'eavesdroppers get an alert when the group answers',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${t1}' and event = 'eavesdrop'`,
      )
    ).n,
  ) === 1,
);
await as(t1, `select public.update_eavesdrop('${gtUp}', false)`);
check(
  'alerts can be switched off',
  !(await as(t1, `select public.my_eavesdrops() as e`))[0].e[0].alerts,
);
await as(t1, `select public.set_eavesdrop('${gtUp}', false)`);
check(
  'eavesdropping stops',
  !(await one(`select count(*)::int as n from eavesdrops where user_id = '${t1}'`)).n,
);
await db.exec(`update profiles set plan = '${t1Plan}' where id = '${t1}'`);

// §8.2 pipeline (service role) + §8.4 Ask: prepare only sees readable answers, finish drops anything else.
const untagged = (await asService(`select public.admin_tldr_untagged(200) as r`)).r;
check(
  'the tagger sees new answers',
  untagged.some((m) => m.body.startsWith('Annual is two months')),
);
const t1Answer = untagged.find((m) => m.body.startsWith('Annual is two months')).id;
const upAnswer = (
  await one(`select id from messages where author_id = '${up2}' and kind = 'answer'`)
).id;
await asService(
  `select public.admin_tldr_save_tags('[{"message_id":"${t1Answer}","themes":[{"theme":"pricing","subtopic":"annual plans","confidence":0.9},{"theme":"nope"}]}]')`,
);
check(
  'tags keep known themes only',
  Number(
    (await one(`select count(*) as n from message_themes where message_id = '${t1Answer}'`)).n,
  ) === 1,
);
check(
  'tagged messages are not offered again',
  !(await asService(`select public.admin_tldr_untagged(200) as r`)).r.some(
    (m) => m.id === t1Answer,
  ),
);
const vec = `[${Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0)).join(',')}]`;
await asService(
  `select public.admin_tldr_save_embeddings('test', '[{"message_id":"${t1Answer}","embedding":${vec}}]')`,
);
check(
  'embeddings are stored',
  !(await asService(`select public.admin_tldr_unembedded(500) as r`)).r.some(
    (m) => m.id === t1Answer,
  ),
);
check(
  'pipeline RPCs are closed to members',
  (await errorOf(as(t1, `select public.admin_tldr_untagged(10)`))) !== null,
);
await asService(
  `select public.admin_tldr_save_insights('[{"kind":"group_insight","group_id":"${gt1}","theme":"pricing","text":"Annual plans with two months free are the default here.","message_ids":["${t1Answer}","${upAnswer}"]}]')`,
);
check(
  'insight citations stay inside their group',
  (
    await one(
      `select source_message_ids::text as s from tldr_items where kind = 'group_insight' and group_id = '${gt1}'`,
    )
  ).s === `{${t1Answer}}`,
);
check(
  'hot themes compute',
  Array.isArray((await asService(`select public.admin_tldr_hot() as r`)).r),
);
await db.exec(`update profiles set plan = 'pro' where id = '${t1}'`);
const lowAnswer = (
  await one(`select id from messages where group_id = '${gtLow}' and kind = 'answer'`)
).id;
await asService(
  `select public.admin_tldr_save_embeddings('test', '[{"message_id":"${lowAnswer}","embedding":${vec}}]')`,
);
const prep = (
  await as(t1, `select public.tldr_ask_prepare('annual pricing secret', null, '${vec}') as p`)
)[0].p;
check('Ask retrieves readable answers semantically', prep.sources[0]?.message_id === t1Answer);
check(
  'Ask never retrieves a group below, even by embedding',
  !prep.sources.some((x) => x.message_id === lowAnswer),
);
const fin = (
  await as(
    t1,
    `select public.tldr_ask_finish('annual pricing', 'Two months free [1].', array['${t1Answer}', '${lowAnswer}']::uuid[]) as f`,
  )
)[0].f;
check(
  'Ask drops citations the asker cannot open',
  fin.citations.length === 1 && fin.citations[0].message_id === t1Answer,
);
check(
  'nobody else can finish into your conversation',
  (await errorOf(
    as(t2, `select public.tldr_ask_finish('x y z', 'a', '{}', '${fin.conversation_id}')`),
  )) === 'not_found',
);
await db.exec(`update profiles set plan = 'member' where id = '${t1}'`);
check(
  'the streamed Ask keeps the Member quota',
  (await errorOf(as(t1, `select public.tldr_ask_prepare('one more please')`))) === 'ask_quota',
);
await db.exec(`update profiles set plan = '${t1Plan}' where id = '${t1}'`);

// [C5] Credits land when the invitee is placed and has a plan, once.
const jarydCredits = async () => Number((await one(`select app.peek_credits('${jaryd}') as n`)).n);
const before = await jarydCredits();
await db.exec(
  `insert into memberships (user_id, group_id, is_primary) values ('${newbie}', '${gt1}', true) on conflict do nothing`,
);
check('no credits before the invitee has a plan', (await jarydCredits()) === before);
await db.exec(`update profiles set plan = 'member' where id = '${newbie}'`);
check('a joined invitee earns the inviter 3 peeks', (await jarydCredits()) === before + 3);
await db.exec(`update profiles set plan = 'pro' where id = '${newbie}'`);
check('invite credits are granted once', (await jarydCredits()) === before + 3);
check(
  'the inviter gets a push when their invite joins',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${jaryd}' and event = 'invite_joined'`,
      )
    ).n,
  ) === 1,
);
const invites = (await as(jaryd, `select public.my_invites() as i`))[0].i;
check(
  'my_invites lists the joined founder and credits earned',
  invites.people.some((x) => x.id === newbie && x.joined_at) && invites.credits_earned >= 3,
);

// [C4] Share pages: your own answer only; public card shows a band, never MRR.
const share = (await as(t2, `select public.create_answer_share('${t1Answer}', true) as s`))[0].s;
check(
  "nobody shares someone else's answer",
  (await errorOf(as(t1, `select public.create_answer_share('${t1Answer}')`))) === 'not_yours',
);
await db.exec('set role anon');
const card = (await db.query(`select public.answer_share('${share}') as c`)).rows[0].c;
await db.exec('reset role');
check(
  'share pages are public with the band, not MRR',
  card.body.startsWith('Annual is two months') &&
    card.band_label &&
    !JSON.stringify(card).includes('mrr'),
);
const anonShare = (await as(t2, `select public.create_answer_share('${t1Answer}', false) as s`))[0]
  .s;
check(
  'hiding identity drops name and product',
  (await one(`select public.answer_share('${anonShare}') as c`)).c.name === null,
);
check(
  'the same choice reuses the share link',
  (await as(t2, `select public.create_answer_share('${t1Answer}', true) as s`))[0].s === share,
);
check(
  'share preview is your own answer only',
  (await as(t2, `select public.answer_share_preview('${t1Answer}') as p`))[0].p?.question ===
    'How do you price annual plans?' &&
    (await as(t1, `select public.answer_share_preview('${t1Answer}') as p`))[0].p === null,
);

// §6.6 Splits: big enough categories get their own group, the rest stays as Mixed.
await db.exec(
  `update app.settings set value = '4' where key = 'split_min_members'; update app.settings set value = '3' where key = 'category_min_members'`,
);
const topBand = (await one(`select id from bands order by sort desc limit 1`)).id;
const gs = (
  await one(
    `insert into groups (band_id, kind, cohort) select '${topBand}', 'band_all', coalesce(max(cohort), 0) + 1 from groups where band_id = '${topBand}' and kind = 'band_all' returning id`,
  )
).id;
const dsParent = (
  await one(
    `insert into daily_questions (group_id, question_date, text, source) values ('${gs}', app.group_today('${gs}'), 'What is working right now?', 'bank') returning id`,
  )
).id;
const splitters = [];
for (const [n, cat] of [
  ['s1', 'saas'],
  ['s2', 'saas'],
  ['s3', 'saas'],
  ['a1', 'ai'],
  ['a2', 'ai'],
]) {
  const id = (
    await one(
      `insert into auth.users (email, raw_user_meta_data) values ('${n}@split.dev', '{"full_name":"${n}"}') returning id`,
    )
  ).id;
  await db.exec(`insert into products (user_id, name, category) values ('${id}', '${n} app', '${cat}');
    insert into memberships (user_id, group_id, is_primary) values ('${id}', '${gs}', true)`);
  splitters.push(id);
}
await db.exec(
  `insert into messages (group_id, author_id, day_question_id, kind, body) values ('${gs}', '${splitters[0]}', '${dsParent}', 'answer', 'Cold email still works.')`,
);
await as(jaryd, `select public.admin_run_splits()`);
const proposal = await one(
  `select id, plan from group_split_proposals where source_group_id = '${gs}' and status = 'proposed'`,
);
check(
  'a grown band group gets a split proposal',
  proposal &&
    proposal.plan.categories.length === 1 &&
    proposal.plan.categories[0].category === 'saas' &&
    proposal.plan.mixed_members === 2,
);
check(
  'members cannot apply splits',
  (await errorOf(as(t1, `select public.admin_apply_split('${proposal.id}')`))) === 'forbidden',
);
const applied = (await as(jaryd, `select public.admin_apply_split('${proposal.id}') as r`))[0].r;
const saasGroup = applied.groups[0].group_id;
check(
  'applying moves the category into its own group',
  applied.moved === 3 &&
    Number(
      (
        await one(
          `select count(*) as n from memberships where group_id = '${saasGroup}' and is_primary and left_at is null`,
        )
      ).n,
    ) === 3,
);
check(
  'the rest stays in the original, now Mixed',
  (await one(`select kind from groups where id = '${gs}'`)).kind === 'mixed' &&
    Number(
      (
        await one(
          `select count(*) as n from memberships where group_id = '${gs}' and is_primary and left_at is null`,
        )
      ).n,
    ) === 2,
);
check(
  'moved members keep the parent as split history',
  (
    await one(
      `select left_reason from memberships where user_id = '${splitters[0]}' and group_id = '${gs}'`,
    )
  ).left_reason === 'split' &&
    (await one(`select parent_group_id from groups where id = '${saasGroup}'`)).parent_group_id ===
      gs,
);
check(
  "today's question and answer carry over to the new group",
  (
    await one(`select count(*)::int as n from messages m join daily_questions d on d.id = m.day_question_id
  where m.group_id = '${saasGroup}' and m.author_id = '${splitters[0]}' and d.text = 'What is working right now?'`)
  ).n === 1,
);
check(
  'moved members hear about the split',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where event = 'group_split' and user_id = '${splitters[1]}'`,
      )
    ).n,
  ) === 1,
);
await as(jaryd, `select public.admin_run_splits()`);
check(
  'a split group is not proposed again',
  Number(
    (await one(`select count(*) as n from group_split_proposals where source_group_id = '${gs}'`))
      .n,
  ) === 1,
);
await db.exec(
  `update app.settings set value = '30' where key = 'split_min_members'; update app.settings set value = '8' where key = 'category_min_members'`,
);

// §6.5 Monthly re-check: up moves now, down needs two checks, a dead key starts grace.
const rr = (
  await one(
    `insert into auth.users (email, raw_user_meta_data) values ('rr@recheck.dev', '{"full_name":"Rae"}') returning id`,
  )
).id;
await db.exec(`insert into products (user_id, name, category) values ('${rr}', 'Rae app', 'saas');
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at, last_checked_at)
    values ('${rr}', 'stripe', 'verified', 'b1_5k', 300000, now() - interval '40 days', now() - interval '40 days');
  insert into revenue_secrets (user_id, provider, payload) values ('${rr}', 'stripe', '{"key":"rk_test_rr"}');
  insert into memberships (user_id, group_id, is_primary) values ('${rr}', app.pick_group('b1_5k', 'saas', 'UTC'), true)`);
const rrGroup = async () =>
  await one(
    `select g.id, g.band_id from memberships m join groups g on g.id = m.group_id where m.user_id = '${rr}' and m.is_primary`,
  );
const lowGroup = (await rrGroup()).id;
const dueRechecks = async () =>
  (
    await asService(
      `select coalesce(jsonb_agg(d), '[]') as rows from public.admin_due_rechecks(500) d`,
    )
  ).rows;
check(
  'connections a month old are due a re-check, with their key',
  (await dueRechecks()).some((r) => r.user_id === rr && r.secret.key === 'rk_test_rr'),
);
check(
  'members cannot run re-checks',
  (await errorOf(as(rr, `select public.admin_recheck_revenue('${rr}', 900000)`)))?.includes(
    'permission denied',
  ),
);
const bandUp = (await asService(`select public.admin_recheck_revenue('${rr}', 900000, 12) as r`)).r;
check(
  'moving up a band moves the primary group now',
  bandUp.result === 'up' &&
    (await rrGroup()).band_id === 'b5_10k' &&
    (
      await one(
        `select left_reason from memberships where user_id = '${rr}' and group_id = '${lowGroup}'`,
      )
    ).left_reason === 'band_move',
);
const change = (await as(rr, `select public.my_band_change() as c`))[0].c;
check(
  'the app gets the move to celebrate',
  change.direction === 'up' &&
    change.to_label === '$5–10k' &&
    change.group_id === (await rrGroup()).id,
);
check(
  'moving up sends a band_up push',
  Number(
    (
      await one(
        `select count(*) as n from app.push_outbox where user_id = '${rr}' and event = 'band_up'`,
      )
    ).n,
  ) === 1,
);
await as(rr, `select public.ack_band_change()`);
check('seeing it clears it', (await as(rr, `select public.my_band_change() as c`))[0].c === null);
check(
  'a re-checked connection is not due again',
  !(await dueRechecks()).some((r) => r.user_id === rr),
);
const below = (await asService(`select public.admin_recheck_revenue('${rr}', 300000) as r`)).r;
check(
  'one check below keeps the band and starts the count',
  below.result === 'below' &&
    (await rrGroup()).band_id === 'b5_10k' &&
    (
      await one(
        `select below_band_since = current_date as ok from revenue_connections where user_id = '${rr}'`,
      )
    ).ok,
);
await db.exec(
  `update revenue_connections set below_band_since = current_date - 30 where user_id = '${rr}'`,
);
const down = (await asService(`select public.admin_recheck_revenue('${rr}', 300000) as r`)).r;
check(
  'a second check below moves down',
  down.result === 'down' &&
    (await rrGroup()).band_id === 'b1_5k' &&
    (await one(`select band_id, below_band_since from revenue_connections where user_id = '${rr}'`))
      .below_band_since === null,
);
check(
  'the old band group stays readable as history',
  (
    await one(
      `select app.was_moved_from('${rr}', g.id) as ok from groups g where g.band_id = 'b5_10k' and g.id in (select group_id from memberships where user_id = '${rr}')`,
    )
  ).ok,
);
const back = (await asService(`select public.admin_recheck_revenue('${rr}', 320000) as r`)).r;
check(
  'back in band clears the below count',
  back.result === 'same' &&
    (await one(`select below_band_since from revenue_connections where user_id = '${rr}'`))
      .below_band_since === null,
);
const dead = (
  await asService(`select public.admin_recheck_revenue('${rr}', p_error => 'invalid_key') as r`)
).r;
check(
  'a key that stops working starts the grace window',
  dead.result === 'grace' &&
    (
      await one(
        `select status = 'disconnected' and grace_until > now() + interval '6 days' as ok from revenue_connections where user_id = '${rr}'`,
      )
    ).ok &&
    (await one(`select app.user_band('${rr}') as b`)).b === 'b1_5k',
);
await db.exec(
  `update revenue_connections set grace_until = now() - interval '1 minute' where user_id = '${rr}'`,
);
check(
  'after the grace window posting is paused',
  (await one(`select app.can_post('${rr}', '${lowGroup}') as ok`)).ok === false,
);
const reverified = (
  await asService(
    `select public.admin_record_revenue('${rr}', 'stripe', 1500000, 20, null, null, null, '{"key":"rk_test_rr2"}') as r`,
  )
).r;
check(
  'reconnecting at a higher band moves the group too',
  reverified.band_id === 'b10_25k' &&
    (await rrGroup()).band_id === 'b10_25k' &&
    (await as(rr, `select public.my_band_change() as c`))[0].c.direction === 'up',
);

// Plan none keeps only the Jaryd DM.
await db.exec(`update profiles set plan = 'none' where id = '${ben}'`);
check(
  'a lapsed founder cannot send in a member DM',
  (await errorOf(as(ben, `select public.send_dm('${dm}', 'Still here?')`))) === 'plan_required',
);
check(
  'a lapsed founder cannot open a member DM',
  (await errorOf(as(ben, `select public.open_dm('${cara}')`))) === 'cannot_dm',
);
const benOfficial = (
  await one(`select id from dm_threads where is_official and '${ben}' in (user_a, user_b)`)
).id;
check(
  'a lapsed founder can still message Jaryd',
  !(await errorOf(as(ben, `select public.send_dm('${benOfficial}', 'My card expired, help?')`))),
);
check(
  'open_jaryd_dm returns the existing Jaryd thread',
  (await as(ben, `select public.open_jaryd_dm() as t`))[0].t === benOfficial,
);
check(
  'paying members can still write to a lapsed founder',
  !(await errorOf(as(cara, `select public.send_dm('${dm}', 'Hope you are back soon')`))),
);
await db.exec(`update profiles set plan = 'member' where id = '${ben}'`);

// Deleting an account removes copies of their words held in other people's rows.
await db.exec(`insert into bookmarks (user_id, message_id, snapshot) values ('${ben}', '${caraAnswer}', '{"body":"copy"}');
  insert into tldr_items (kind, period, message_id, text, excerpt, period_start, period_end) values ('top_answer', 'week', '${caraAnswer}', 'copy', 'copy', current_date - 6, current_date)`);
check(
  "before deletion, Ben's DM quotes Cara's answer",
  (
    await one(
      `select count(*)::int as n from dm_messages where quoted_message_id = '${caraAnswer}' and quote_snapshot is not null`,
    )
  ).n > 0,
);
await asService(`select public.admin_scrub_user_content('${cara}')`);
check(
  'deletion wipes her answers',
  (await one(`select body from messages where id = '${caraAnswer}'`)).body === '',
);
check(
  'deletion drops quotes, bookmarks and TLDR copies of her answers',
  (
    await one(`select
  (select count(*) from dm_messages where quoted_message_id = '${caraAnswer}' and quote_snapshot is not null)
  + (select count(*) from bookmarks where message_id = '${caraAnswer}')
  + (select count(*) from tldr_items where message_id = '${caraAnswer}') as n`)
  ).n == 0,
);

// D40: every founder has their own unambiguous code, it works however it's typed, and it credits them.
const codes = (
  await db.query(`select p.id, c.code from profiles p left join invite_codes c on c.user_id = p.id`)
).rows;
check(
  'every profile has exactly one invite code',
  codes.every((r) => r.code) && new Set(codes.map((r) => r.code)).size === codes.length,
);
check(
  'codes skip I, O, 0 and 1',
  codes.every((r) => /^HTG-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/.test(r.code)),
);
check(
  'a code with ambiguous characters is rejected',
  !!(await errorOf(
    db.query(`update invite_codes set code = 'HTG-OOII-01' where user_id = '${tom}'`),
  )),
);
const loose = tomCode.toLowerCase().replace(/-/g, ' ');
check(
  'codes match without case, dashes or the HTG prefix',
  (await as(newbie, `select public.invite_code_status('${loose}') as s`))[0].s.inviter?.id ===
    tom &&
    (
      await as(
        newbie,
        `select public.invite_code_status('${tomCode.slice(4).replace('-', '')}') as s`,
      )
    )[0].s.inviter?.id === tom,
);
check(
  'my_invites returns your own code, not the demo code',
  (await as(tom, `select public.my_invites() as i`))[0].i.code === tomCode,
);
const noAccess = (
  await one(`insert into auth.users (email) values ('noaccess@test.dev') returning id`)
).id;
const noAccessCode = (await one(`select code from invite_codes where user_id = '${noAccess}'`))
  .code;
check(
  'a code-less sign-up cannot invite',
  (await as(newbie, `select public.invite_code_status('${noAccessCode}') as s`))[0].s.valid ===
    false,
);
const viaTom = (await one(`insert into auth.users (email) values ('viatom@test.dev') returning id`))
  .id;
check(
  'redeeming a personal code credits its owner',
  (await as(viaTom, `select public.redeem_invite('${loose}') as r`))[0].r.status === 'ok' &&
    (await one(`select inviter_id, code from invite_redemptions where invitee_id = '${viaTom}'`))
      .inviter_id === tom,
);

// D41: only placed, paying members can invite with their own code; both sides get the peeks.
check(
  'a joined invitee gets 3 peeks too',
  Number((await one(`select app.peek_credits('${newbie}') as n`)).n) === 3,
);
const status = async (code) =>
  (await as(viaTom, `select public.invite_code_status('${code}') as s`))[0].s.valid;
await db.exec(`update profiles set plan = 'none' where id = '${tom}'`);
check(
  "a lapsed member's code does not redeem",
  (await status(tomCode)) === false &&
    (await as(tom, `select public.my_invites() as i`))[0].i.blocker === 'no_plan' &&
    (await as(tom, `select public.my_invites() as i`))[0].i.code === null,
);
await db.exec(`update profiles set plan = 'member' where id = '${tom}'`);
await db.exec(
  `update profiles set plan = 'pro', access_granted_at = now() where id = '${noAccess}'`,
);
check(
  "a paying founder who isn't placed cannot invite yet",
  (await status(noAccessCode)) === false &&
    (await as(noAccess, `select public.my_invites() as i`))[0].i.blocker === 'not_placed',
);
check(
  'a placed, paying member can invite',
  (await status(tomCode)) === true &&
    (await as(tom, `select public.my_invites() as i`))[0].i.blocker === null,
);
check('DEMOHTG still works', (await status('DEMOHTG')) === true);

// Parallel drains must not claim the same outbox rows.
const pendingBefore = Number(
  (await one(`select count(*) as n from app.push_outbox where status = 'pending'`)).n,
);
const firstClaim = (await asService(`select public.admin_claim_push_batch(80) as b`)).b;
const secondClaim = (await asService(`select public.admin_claim_push_batch(80) as b`)).b;
check(
  'a push drain claims pending rows once',
  pendingBefore > 0 &&
    firstClaim.length === Math.min(pendingBefore, 80) &&
    firstClaim.every((row) => row.status === 'sending') &&
    !secondClaim.some((row) => firstClaim.some((claimed) => claimed.id === row.id)),
);
await db.exec(
  `update app.push_outbox set claimed_at = now() - interval '6 minutes' where id = '${firstClaim[0].id}'`,
);
check(
  'a stalled claim is retried',
  (await asService(`select public.admin_claim_push_batch(80) as b`)).b.some(
    (row) => row.id === firstClaim[0].id,
  ),
);

// D44 attachments + D45 polls, in a fresh group.
const mkUser = async (email, name) =>
  (
    await one(
      `insert into auth.users (email, raw_user_meta_data) values ('${email}', '{"full_name":"${name}"}') returning id`,
    )
  ).id;
const ava = await mkUser('ava@test.dev', 'Ava');
const bo = await mkUser('bo@test.dev', 'Bo');
const cy = await mkUser('cy@test.dev', 'Cy');
const dot = await mkUser('dot@test.dev', 'Dot');
const gp = (await one(`insert into groups (band_id, cohort) values ('b1_5k', 7) returning id`)).id;
await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${ava}', 'stripe', 'verified', 'b1_5k', 200000, now()), ('${bo}', 'stripe', 'verified', 'b1_5k', 300000, now()),
    ('${cy}', 'stripe', 'verified', 'b1_5k', 250000, now()), ('${dot}', 'stripe', 'verified', 'b1_5k', 260000, now());
  update profiles set plan = 'member' where id in ('${ava}', '${bo}', '${cy}', '${dot}');
  insert into memberships (user_id, group_id, is_primary) values ('${ava}', '${gp}', true), ('${bo}', '${gp}', true), ('${cy}', '${gp}', true);
`);
const dayP = (await as(ava, `select public.group_state('${gp}') as s`))[0].s.today.id;
check(
  "a poll needs today's answer first",
  (await errorOf(
    as(ava, `select public.create_poll('${gp}', 'Best channel?', array['SEO','Ads'])`),
  )) === 'answer_first',
);
await as(ava, `select public.post_answer('${dayP}', 'Ava answer')`);
await as(bo, `select public.post_answer('${dayP}', 'Bo answer')`);

const video = JSON.stringify([
  {
    kind: 'video',
    path: `${gp}/${ava}/v.mp4`,
    poster_path: `${gp}/${ava}/v.jpg`,
    mime: 'video/mp4',
    size_bytes: 900000000,
    duration_ms: 12000,
    width: 1080,
    height: 1920,
  },
]);
const vid = (await as(ava, `select public.post_message('${gp}', '', '${video}') as id`))[0].id;
check(
  'video attachments keep kind, size, duration and poster',
  (
    await one(
      `select kind = 'video' and size_bytes = 900000000 and duration_ms = 12000 and poster_path like '%v.jpg' as ok from message_media where message_id = '${vid}'`,
    )
  ).ok,
);
check(
  'a poster outside your folder is refused',
  (await errorOf(
    as(
      ava,
      `select public.post_message('${gp}', '', '[{"kind":"video","path":"${gp}/${ava}/w.mp4","poster_path":"${gp}/${bo}/w.jpg"}]')`,
    ),
  )) === 'bad_media_path',
);
check(
  'files over 1 GB are refused',
  (await errorOf(
    as(
      ava,
      `select public.post_message('${gp}', '', '[{"kind":"file","path":"${gp}/${ava}/big.zip","size_bytes":2000000000}]')`,
    ),
  )) === 'file_too_large',
);
check(
  'GIFs must come from GIPHY',
  (await errorOf(
    as(
      ava,
      `select public.post_message('${gp}', '', '[{"kind":"gif","giphy_id":"abc","url":"https://evil.example/x.gif"}]')`,
    ),
  )) === 'bad_gif',
);
const gifMsg = (
  await as(
    bo,
    `select public.post_message('${gp}', '', '[{"kind":"gif","giphy_id":"3o7TKz","url":"https://media2.giphy.com/media/v1.Y2lk/3o7TKz/giphy.gif?cid=1&rid=giphy.gif","width":480,"height":270}]') as id`,
  )
)[0].id;
check(
  'a GIPHY GIF is stored by URL, no file',
  (
    await one(
      `select path is null and giphy_id = '3o7TKz' as ok from message_media where message_id = '${gifMsg}'`,
    )
  ).ok,
);
check(
  'a file keeps its name',
  !!(
    await as(
      bo,
      `select public.post_message('${gp}', 'deck', '[{"kind":"file","path":"${gp}/${bo}/deck.pdf","mime":"application/pdf","name":"Q3 deck.pdf","size_bytes":4200000}]') as id`,
    )
  )[0].id,
);
check(
  '5 attachments are refused',
  (await errorOf(
    as(
      bo,
      `select public.post_message('${gp}', '', '[${Array(5).fill(`{"kind":"gif","giphy_id":"a","url":"https://i.giphy.com/a.gif"}`).join(',')}]')`,
    ),
  )) === 'too_many_images',
);
await db.exec(
  `grant select on storage.objects to authenticated; insert into storage.objects (bucket_id, name) values ('message-media', '${gp}/${ava}/v.mp4'), ('message-media', '${gp}/${ava}/v.jpg')`,
);
check(
  'a member who answered can read the video and its poster',
  (
    await as(
      bo,
      `select name from storage.objects where bucket_id = 'message-media' and name like '${gp}/${ava}/%'`,
    )
  ).length === 2,
);
check(
  "a member who hasn't answered cannot read the video or poster",
  (
    await as(
      cy,
      `select name from storage.objects where bucket_id = 'message-media' and name like '${gp}/${ava}/%'`,
    )
  ).length === 0,
);
check(
  'outsiders cannot read the video or poster',
  (
    await as(
      dot,
      `select name from storage.objects where bucket_id = 'message-media' and name like '${gp}/${ava}/%'`,
    )
  ).length === 0,
);
const vidPaths = (await as(ava, `select public.delete_message('${vid}') as p`))[0].p;
check(
  'deleting a video returns the file and its poster',
  vidPaths.length === 2 && vidPaths.includes(`${gp}/${ava}/v.jpg`),
);

await db.exec(`update profiles set plan = 'pro' where id = '${ava}'`);
const dmP = (await as(ava, `select public.open_dm('${bo}') as t`))[0].t;
const dmFile = (
  await as(
    ava,
    `select public.send_dm('${dmP}', '', '[{"kind":"video","path":"${dmP}/${ava}/c.mov","poster_path":"${dmP}/${ava}/c.jpg","mime":"video/quicktime"},{"kind":"gif","giphy_id":"xyz","url":"https://i.giphy.com/xyz.gif"}]') as id`,
  )
)[0].id;
check(
  'DMs carry videos and GIFs',
  Number((await one(`select count(*) as n from dm_media where dm_message_id = '${dmFile}'`)).n) ===
    2,
);
check(
  'DM media must still sit in your own thread folder',
  (await errorOf(
    as(ava, `select public.send_dm('${dmP}', '', '[{"kind":"file","path":"${gp}/${ava}/x.pdf"}]')`),
  )) === 'bad_media_path',
);
check(
  'deleting a DM video returns file + poster, never the GIF',
  JSON.stringify((await as(ava, `select public.delete_dm('${dmFile}') as p`))[0].p.sort()) ===
    JSON.stringify([`${dmP}/${ava}/c.jpg`, `${dmP}/${ava}/c.mov`]),
);
const iosVideo = (
  await as(
    ava,
    `select public.send_dm('${dmP}', '', '[{"kind":"video","path":"${dmP}/${ava}/i.mov","mime":"video/quicktime","duration_ms":5431.333,"width":1080.0,"height":1920,"size_bytes":5431488}]') as id`,
  )
)[0].id;
check(
  'fractional iOS durations are rounded, not refused',
  (
    await one(
      `select duration_ms = 5431 and width = 1080 as ok from dm_media where dm_message_id = '${iosVideo}'`,
    )
  ).ok,
);
const note = (
  await as(
    ava,
    `select public.send_dm('${dmP}', '', '[{"kind":"video_note","path":"${dmP}/${ava}/n.mov","poster_path":"${dmP}/${ava}/n.jpg","mime":"video/quicktime","duration_ms":6000}]') as id`,
  )
)[0].id;
check(
  'DMs carry video notes with a poster',
  (
    await one(
      `select kind = 'video_note' and poster_path like '%n.jpg' as ok from dm_media where dm_message_id = '${note}'`,
    )
  ).ok,
);
check(
  'video notes over a minute are refused',
  (await errorOf(
    as(
      ava,
      `select public.send_dm('${dmP}', '', '[{"kind":"video_note","path":"${dmP}/${ava}/l.mov","duration_ms":120000}]')`,
    ),
  )) === 'video_note_too_long',
);
check(
  'video notes are DM-only',
  (await errorOf(
    as(
      ava,
      `select public.post_message('${gp}', '', '[{"kind":"video_note","path":"${gp}/${ava}/n.mov"}]')`,
    ),
  )) === 'bad_media',
);
check(
  'polls are group-only (no DM poll RPC)',
  !!(await errorOf(as(ava, `select public.create_poll('${dmP}', 'x', array['a','b'])`))),
);

check(
  'a poll needs at least two distinct options',
  (await errorOf(
    as(ava, `select public.create_poll('${gp}', 'Best channel?', array['SEO', ' seo '])`),
  )) === 'poll_options',
);
check(
  'a poll end time must be in the future',
  (await errorOf(
    as(
      ava,
      `select public.create_poll('${gp}', 'Best channel?', array['SEO','Ads'], p_ends_at => now() - interval '1 hour')`,
    ),
  )) === 'bad_end_time',
);
check(
  'poll text goes through the filter',
  (await errorOf(as(ava, `select public.create_poll('${gp}', 'kys', array['SEO','Ads'])`))) ===
    'blocked_content',
);
const pollMsg = (
  await as(
    ava,
    `select public.create_poll('${gp}', 'Best channel?', array['SEO','Ads','SEO'], p_hide_voters => true) as id`,
  )
)[0].id;
const pollId = (await one(`select id from polls where message_id = '${pollMsg}'`)).id;
const optIds = (
  await db.query(`select id from poll_options where poll_id = '${pollId}' order by sort`)
).rows.map((r) => r.id);
check(
  'create_poll posts a chat message and dedupes options',
  optIds.length === 2 &&
    (
      await one(
        `select kind = 'chat' and body = 'Best channel?' as ok from messages where id = '${pollMsg}'`,
      )
    ).ok,
);
check(
  "a member who hasn't answered can't see the poll",
  (await as(cy, `select id from polls where id = '${pollId}'`)).length === 0 &&
    (await as(cy, `select public.poll_results(array['${pollMsg}'::uuid]) as r`))[0].r.length === 0,
);
check(
  "outsiders can't see or vote",
  (await as(dot, `select public.poll_results(array['${pollMsg}'::uuid]) as r`))[0].r.length === 0 &&
    (await errorOf(
      as(dot, `select public.vote_poll('${pollId}', array['${optIds[0]}'::uuid])`),
    )) === 'cannot_vote',
);
check(
  'single-choice polls take one option',
  (await errorOf(
    as(
      bo,
      `select public.vote_poll('${pollId}', array['${optIds[0]}'::uuid, '${optIds[1]}'::uuid])`,
    ),
  )) === 'single_choice',
);
const v1 = (
  await as(bo, `select public.vote_poll('${pollId}', array['${optIds[0]}'::uuid]) as r`)
)[0].r;
check(
  'voting returns counts and your vote',
  v1.options[0].votes === 1 && v1.my_votes[0] === optIds[0] && v1.voters_total === 1,
);
const v2 = (
  await as(bo, `select public.vote_poll('${pollId}', array['${optIds[1]}'::uuid]) as r`)
)[0].r;
check(
  'voting again moves a single-choice vote',
  v2.options[0].votes === 0 && v2.options[1].votes === 1,
);
await as(ava, `select public.vote_poll('${pollId}', array['${optIds[1]}'::uuid])`);
const hidden = (await as(ava, `select public.poll_results(array['${pollMsg}'::uuid]) as r`))[0]
  .r[0];
check(
  'hidden voters are never returned, not even to the author',
  hidden.options.every((o) => o.voters === null) && hidden.options[1].votes === 2,
);
check(
  "other people's votes are not readable directly",
  (await as(ava, `select user_id from poll_votes where poll_id = '${pollId}'`)).every(
    (r) => r.user_id === ava,
  ),
);
check(
  'a vote bumps the poll version for Realtime',
  Number((await one(`select version from polls where id = '${pollId}'`)).version) === 3,
);
check(
  'only the author adds options unless allowed',
  (await errorOf(as(bo, `select public.add_poll_option('${pollId}', 'Referrals')`))) ===
    'no_new_options' &&
    !!(await as(ava, `select public.add_poll_option('${pollId}', 'Referrals') as id`))[0].id,
);
check(
  'duplicate options are refused',
  (await errorOf(as(ava, `select public.add_poll_option('${pollId}', 'referrals')`))) ===
    'duplicate_option',
);
check(
  "a poll question can't be edited",
  (await errorOf(as(ava, `select public.edit_message('${pollMsg}', 'Worst channel?')`))) ===
    'cannot_edit_poll',
);
check(
  'only the author closes a poll',
  (await errorOf(as(bo, `select public.close_poll('${pollId}')`))) === 'not_yours',
);
await as(ava, `select public.close_poll('${pollId}')`);
check(
  'a closed poll takes no votes',
  (await errorOf(as(bo, `select public.vote_poll('${pollId}', array['${optIds[0]}'::uuid])`))) ===
    'poll_closed',
);

const openMsg = (
  await as(
    bo,
    `select public.create_poll('${gp}', 'Ship Friday?', array['Yes','No'], true, true, false, now() + interval '1 day') as id`,
  )
)[0].id;
const openId = (await one(`select id from polls where message_id = '${openMsg}'`)).id;
const openOpts = (
  await db.query(`select id from poll_options where poll_id = '${openId}' order by sort`)
).rows.map((r) => r.id);
await as(
  ava,
  `select public.vote_poll('${openId}', array['${openOpts[0]}'::uuid, '${openOpts[1]}'::uuid])`,
);
check(
  'multi-choice polls take several options',
  (await as(ava, `select public.poll_results(array['${openMsg}'::uuid]) as r`))[0].r[0].my_votes
    .length === 2,
);
check(
  'anyone can add an option when allowed',
  !!(await as(ava, `select public.add_poll_option('${openId}', 'Monday') as id`))[0].id,
);
const faces = (await as(bo, `select public.poll_results(array['${openMsg}'::uuid]) as r`))[0].r[0]
  .options[0].voters;
check(
  'open polls show voter faces',
  faces.length === 1 && faces[0].id === ava && faces[0].name === 'Ava',
);
await as(bo, `select public.block_user('${ava}')`);
check(
  'blocked people drop out of voter faces, counts stay',
  (await as(bo, `select public.poll_results(array['${openMsg}'::uuid]) as r`))[0].r[0].options[0]
    .voters.length === 0 &&
    (await as(bo, `select public.poll_results(array['${openMsg}'::uuid]) as r`))[0].r[0].options[0]
      .votes === 1,
);
await as(bo, `select public.unblock_user('${ava}')`);
check(
  'a poll message is reportable like any message',
  !!(await as(ava, `select public.report('message', '${openMsg}', 'spam') as id`))[0].id &&
    (
      await one(
        `select subject_user_id = '${bo}' as ok from reports where target_id = '${openMsg}'`,
      )
    ).ok,
);
await db.exec(`update polls set ends_at = now() - interval '1 minute' where id = '${openId}'`);
check(
  'the end time is enforced server-side',
  (await errorOf(
    as(ava, `select public.vote_poll('${openId}', array['${openOpts[0]}'::uuid])`),
  )) === 'poll_closed' &&
    (await as(ava, `select public.poll_results(array['${openMsg}'::uuid]) as r`))[0].r[0].closed ===
      true,
);
await db.exec(`update messages set hidden_at = now() where id = '${openMsg}'`);
check(
  'a hidden poll message hides the poll',
  (await as(ava, `select public.poll_results(array['${openMsg}'::uuid]) as r`))[0].r.length === 0,
);
check(
  'clients cannot write polls or votes directly',
  !!(await errorOf(
    as(
      ava,
      `insert into poll_votes (poll_id, option_id, user_id) values ('${pollId}', '${optIds[0]}', '${ava}')`,
    ),
  )),
);

// Peek Pool (D53). G ($5–10k): ana (Pro, renewed, eligible), bea (Pro, never renewed),
// cal (Member). Below in L ($1–5k): pip (Pro) peeks, uma (Ultimate) eavesdrops.
await db.exec(`update app.settings set value = 'true'::jsonb where key = 'peek_pool_enabled'`);
const [ppA, ppB, ppC, ppP, ppU] = await Promise.all(
  ['ana', 'bea', 'cal', 'pip', 'uma'].map(
    async (n) =>
      (
        await one(
          `insert into auth.users (email, raw_user_meta_data) values ('${n}@pool.dev', '{"full_name":"${n}"}') returning id`,
        )
      ).id,
  ),
);
const [ppG, ppL] = await Promise.all(
  ['b5_10k', 'b1_5k'].map(
    async (b) =>
      (
        await one(
          `insert into groups (band_id, category, kind) values ('${b}', 'ai', 'category') returning id`,
        )
      ).id,
  ),
);
await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${ppA}', 'stripe', 'verified', 'b5_10k', 600000, now()), ('${ppB}', 'stripe', 'verified', 'b5_10k', 610000, now()),
    ('${ppC}', 'stripe', 'verified', 'b5_10k', 620000, now()), ('${ppP}', 'stripe', 'verified', 'b1_5k', 200000, now()),
    ('${ppU}', 'stripe', 'verified', 'b1_5k', 300000, now());
  update profiles set plan = 'pro' where id in ('${ppA}', '${ppB}', '${ppP}');
  update profiles set plan = 'member' where id = '${ppC}';
  update profiles set plan = 'ultimate' where id = '${ppU}';
  insert into memberships (user_id, group_id, is_primary) values
    ('${ppA}', '${ppG}', true), ('${ppB}', '${ppG}', true), ('${ppC}', '${ppG}', true),
    ('${ppP}', '${ppL}', true), ('${ppU}', '${ppL}', true);
  insert into app.subscription_events (user_id, type, product_id, event_at) values ('${ppA}', 'RENEWAL', 'htg_pro_monthly', now() - interval '3 days');
  insert into app.subscription_events (user_id, type, product_id, event_at) values ('${ppB}', 'RENEWAL_INTRO', 'htg_pro_monthly', now() - interval '3 days');
  insert into app.subscription_events (user_id, type, product_id, event_at, price_cents, net_cents) values
    ('${ppP}', 'RENEWAL', 'htg_pro_monthly', now() - interval '2 days', 1800, 1530),
    ('${ppU}', 'RENEWAL', 'htg_ultimate_monthly', now() - interval '2 days', 3900, 3315);
  insert into daily_questions (group_id, question_date, text, source)
    select '${ppG}', app.group_today('${ppG}') - i, 'Pool question ' || i, 'bank' from generate_series(0, 10) i;
  insert into daily_questions (group_id, question_date, text, source) values ('${ppL}', app.group_today('${ppL}'), 'Below question', 'bank');
`);
const ppDay = async (i) =>
  (
    await one(
      `select id from daily_questions where group_id = '${ppG}' and question_date = app.group_today('${ppG}') - ${i}`,
    )
  ).id;
for (let i = 0; i <= 8; i += 1) {
  const dq = await ppDay(i);
  await db.exec(`insert into messages (group_id, author_id, day_question_id, kind, body) values
    ('${ppG}', '${ppA}', '${dq}', 'answer', 'Ana day ${i}'), ('${ppG}', '${ppB}', '${dq}', 'answer', 'Bea day ${i}')
    ${i <= 1 ? `, ('${ppG}', '${ppC}', '${dq}', 'answer', 'Cal day ${i}')` : ''}`);
}
const ppElig = async (u) =>
  Number(
    (
      await one(
        `select count(*) as n from app.peek_pool_eligibility where user_id = '${u}' and group_id = '${ppG}' and to_at is null`,
      )
    ).n,
  );
check('Peek Pool: 9 answers is not eligible yet', (await ppElig(ppA)) === 0);
const ppDq9 = await ppDay(9);
await db.exec(`insert into messages (group_id, author_id, day_question_id, kind, body) values
  ('${ppG}', '${ppA}', '${ppDq9}', 'answer', 'Ana day 9'), ('${ppG}', '${ppB}', '${ppDq9}', 'answer', 'Bea day 9')`);
check('Peek Pool: Pro + 10 answers + a full-price renewal is eligible', (await ppElig(ppA)) === 1);
check('Peek Pool: an intro-price renewal does not count', (await ppElig(ppB)) === 0);
check(
  'Peek Pool: Jaryd DMs a deep-link card on eligibility',
  Number(
    (
      await one(
        `select count(*) as n from dm_media dm join dm_messages m on m.id = dm.dm_message_id join dm_threads t on t.id = m.thread_id
         where dm.kind = 'card' and dm.url like '/earn?tab=pool%' and t.is_official and (t.user_a = '${ppA}' or t.user_b = '${ppA}')`,
      )
    ).n,
  ) === 1,
);

const ppL0 = (
  await one(
    `select id from daily_questions where group_id = '${ppL}' and question_date = app.group_today('${ppL}')`,
  )
).id;
await db.exec(`insert into messages (group_id, author_id, day_question_id, kind, body) values
  ('${ppL}', '${ppP}', '${ppL0}', 'answer', 'Pip answers'), ('${ppL}', '${ppU}', '${ppL0}', 'answer', 'Uma answers')`);
const ppDate = async (i) =>
  (await one(`select (app.group_today('${ppG}') - ${i})::text as d`)).d;
const ppDq1 = await ppDay(1);
check(
  'Peek Pool: Pro cannot read a past day before peeking it',
  !(await one(`select app.can_read_day('${ppP}', '${ppDq1}') as ok`)).ok,
);
await as(ppP, `select public.start_peek('${ppG}')`);
await as(ppP, `select public.start_peek('${ppG}', '${await ppDate(1)}')`);
check(
  'Peek Pool: a Pro peek opens a past day',
  (await one(`select app.can_read_day('${ppP}', '${ppDq1}') as ok`)).ok,
);
check(
  'Peek Pool: a future day cannot be peeked',
  (await errorOf(as(ppP, `select public.start_peek('${ppG}', current_date + 30)`))) === 'bad_date',
);
await as(ppU, `select public.set_eavesdrop('${ppG}', true)`);
await as(ppU, `select public.start_peek('${ppG}', '${await ppDate(1)}')`);
await as(ppU, `select public.start_peek('${ppG}', '${await ppDate(2)}')`);
check(
  'Peek Pool: eavesdroppers\u2019 reads are flagged for 2×',
  Number(
    (
      await one(
        `select count(*) as n from peeks where user_id = '${ppU}' and group_id = '${ppG}' and eavesdrop`,
      )
    ).n,
  ) === 2,
);

// pip: 1530 over 2 reads; uma: 3315 over 2 reads at 2× → gross 4845, pool 30% = 1453.
// Units: ana 6 (eligible), bea 6, cal 4 → only ana's count; bea and cal see "could have".
const ppMe = async (u) => (await as(u, `select public.peek_pool_me('${ppG}') as p`))[0].p;
const anaPool = await ppMe(ppA);
check(
  'Peek Pool: gross peek value and a 30% pool',
  anaPool.gross_cents === 4845 && anaPool.pool_cents === 1453 && anaPool.reads === 4,
);
check(
  'Peek Pool: eavesdrops weigh 2× in units',
  anaPool.units === 16 && anaPool.eligible_units === 6,
);
check(
  'Peek Pool: the eligible member takes the pool (floors per answer)',
  anaPool.me.eligible && anaPool.me.amount_cents >= 1450 && anaPool.me.amount_cents <= 1453,
);
const beaPool = await ppMe(ppB);
const calPool = await ppMe(ppC);
check(
  "Peek Pool: members who aren't eligible earn nothing but see what they could have",
  beaPool.me.amount_cents === 0 &&
    beaPool.me.could_cents >= 1450 &&
    calPool.me.amount_cents === 0 &&
    calPool.me.could_cents >= 960 &&
    calPool.me.could_cents <= 969,
);
check(
  'Peek Pool: eligibility checklist',
  calPool.me.answers === 2 &&
    calPool.me.answers_needed === 10 &&
    !calPool.me.pro_or_ultimate &&
    beaPool.me.pro_or_ultimate &&
    !beaPool.me.renewed,
);
check(
  'Peek Pool: only members see a group pool',
  !!(await errorOf(as(ppP, `select public.peek_pool_me('${ppG}')`))),
);
const ppHist = (await as(ppA, `select public.peek_pool_history('${ppG}', 14) as h`))[0].h;
check(
  'Peek Pool: history shows bands, never who',
  ppHist.items.length >= 4 &&
    ppHist.items.every((i) => !('user_id' in i) && i.band_label === '$1–5k') &&
    ppHist.bands[0]?.pct === 100,
);
const ppAns = (await as(ppA, `select public.peek_pool_answers('${ppG}') as a`))[0].a;
check(
  'Peek Pool: earnings by answer',
  ppAns.answers.length === 3 && ppAns.answers[0].units === 3 && ppAns.answers[0].eavesdrops === 1,
);
const anaChat = (await as(ppA, `select public.group_pool('${ppG}') as p`))[0].p;
check(
  'Peek Pool: chat shows peeks + earnings on your own answers',
  anaChat.pool_cents === 1453 && Object.keys(anaChat.answers).length === 3,
);

await as(jaryd, `select public.admin_peek_pool_boost('${ppG}', null, 1500, 'Launch')`);
check(
  'Peek Pool: an admin boost adds to the group pool',
  (await ppMe(ppA)).pool_cents === 2953,
);
check(
  'Peek Pool: boosts are admin-only',
  (await errorOf(as(ppA, `select public.admin_peek_pool_boost('${ppG}', null, 500, 'x')`))) ===
    'forbidden',
);
check(
  'Peek Pool: the pool share is capped at 50%',
  (await errorOf(as(jaryd, `select public.admin_peek_pool_settings(null, 60, null)`))) ===
    'pct_out_of_range',
);
check(
  'Peek Pool: the current month cannot close',
  (await errorOf(as(jaryd, `select public.admin_peek_pool_close(app.pp_this_month())`))) ===
    'month_open',
);

// Move the month's activity back a month, then close it.
await db.exec(`
  update peeks set created_at = created_at - interval '1 month' where group_id = '${ppG}';
  update messages set created_at = created_at - interval '1 month 1 day' where group_id = '${ppG}';
  update app.peek_pool_eligibility set from_at = from_at - interval '1 month 1 day' where group_id = '${ppG}';
  update app.subscription_events set event_at = event_at - interval '1 month' where user_id in ('${ppP}', '${ppU}');
  update peek_pool_boosts set month = (app.pp_this_month() - interval '1 month')::date where group_id = '${ppG}';
`);
const ppClosed = (
  await as(
    jaryd,
    `select public.admin_peek_pool_close((app.pp_this_month() - interval '1 month')::date) as c`,
  )
)[0].c;
const anaEarn = await one(
  `select amount_cents, status from peek_pool_earnings where user_id = '${ppA}' and group_id = '${ppG}'`,
);
check(
  'Peek Pool: closing a month makes earnings payable',
  ppClosed.closed && anaEarn?.status === 'payable' && anaEarn.amount_cents >= 2940,
);
check(
  "Peek Pool: members who weren't eligible get no earnings row",
  !(await one(`select 1 as x from peek_pool_earnings where user_id in ('${ppB}', '${ppC}')`)),
);
check(
  'Peek Pool: a month closes once',
  (
    await as(
      jaryd,
      `select public.admin_peek_pool_close((app.pp_this_month() - interval '1 month')::date) as c`,
    )
  )[0].c.closed === false,
);
check(
  'Peek Pool: earnings list pool months next to bounties',
  (await as(ppA, `select public.my_earnings() as e`))[0].e.history.some(
    (h) => h.source === 'peek_pool' && h.status === 'payable',
  ),
);
await db.exec(`insert into app.payout_accounts (user_id, stripe_account_id, payouts_enabled) values ('${ppA}', 'acct_pool_test', true)`);
const ppDue = (await asService(`select public.admin_bounty_payouts_due() as d`)).d.find(
  (d) => d.user_id === ppA,
);
check(
  'Peek Pool: payable pool earnings join the Monday payout',
  ppDue?.earning_ids.length === 1 && ppDue.claim_ids.length === 0,
);
await db.exec(`select set_config('request.jwt.claim.role', 'service_role', false)`);
await asService(
  `select public.admin_record_bounty_payout('${ppA}', '{}'::uuid[], ${ppDue.amount_cents}, 'stripe', 'tr_pool', null, array['${ppDue.earning_ids[0]}']::uuid[])`,
);
await db.exec(`select set_config('request.jwt.claim.role', '', false)`);
check(
  'Peek Pool: a recorded payout marks pool earnings paid',
  (await one(`select status from peek_pool_earnings where user_id = '${ppA}'`)).status === 'paid',
);

await db.exec(`select app.group_recaps_weekly('${ppG}', date_trunc('week', now())::date)`);
const ppRecaps = (await as(ppA, `select public.group_recaps('${ppG}') as r`))[0].r;
check(
  'Peek Pool: weekly recap lands in the group with a push',
  ppRecaps.length === 1 &&
    Number(
      (
        await one(
          `select count(*) as n from app.push_outbox where user_id = '${ppC}' and event = 'group_recap'`,
        )
      ).n,
    ) === 1,
);
check(
  'Peek Pool: recaps are for members only',
  !!(await errorOf(as(ppP, `select public.group_recap('${ppRecaps[0].id}')`))),
);
await db.exec(`update app.settings set value = 'false'::jsonb where key = 'peek_pool_enabled'`);

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll migrations applied and access checks passed.');

// DM reach (D54): Pro can DM founders at or below their band without a shared group; not upward.
const dmHi = (await one(`insert into auth.users (email) values ('dmhi@test.dev') returning id`)).id;
const dmLo = (await one(`insert into auth.users (email) values ('dmlo@test.dev') returning id`)).id;
await db.exec(`
  insert into revenue_connections (user_id, provider, status, band_id, mrr_cents, verified_at) values
    ('${dmHi}', 'stripe', 'verified', 'b25_50k', 3000000, now()),
    ('${dmLo}', 'stripe', 'verified', 'b1_5k', 200000, now());
  update profiles set plan = 'pro' where id in ('${dmHi}', '${dmLo}');
`);
check(
  'Pro can open a DM with a founder below their band (D54)',
  !!(await as(dmHi, `select public.open_dm('${dmLo}') as t`))[0].t,
);
const dmUp = await errorOf(as(dmLo, `select public.open_dm('${ben}')`));
check('Pro cannot open a DM with a founder above their band without a shared group', dmUp === 'cannot_dm');
await db.exec(`update profiles set plan = 'member' where id = '${dmHi}'`);
check(
  'Members reaching down get the Pro upsell, not a hard no',
  (await errorOf(as(dmHi, `select public.open_dm('${cara}')`))) === 'dm_needs_pro',
);

// Fixture scope (D56): seeded/review founders are only visible to admins and fixture accounts.
const fx = (await one(`insert into auth.users (email) values ('fx@seed.htg.test') returning id`)).id;
const fxGroup = (await one(`insert into groups (band_id, kind, cohort, timezone) values ('b25_50k', 'band_all', 99, 'UTC') returning id`)).id;
await db.exec(`insert into memberships (user_id, group_id, is_primary) values ('${fx}', '${fxGroup}', true)`);
check(
  'a fixture group above is hidden from a real founder (D56)',
  (await one(`select app.bands_above('${dmLo}', '${fxGroup}') as n`)).n === null,
);
await db.exec(`update profiles set is_admin = true where id = '${dmLo}'`);
check(
  'admins still see fixture groups above them (D56)',
  (await one(`select app.bands_above('${dmLo}', '${fxGroup}') as n`)).n > 0,
);
await db.exec(`update profiles set is_admin = false where id = '${dmLo}'`);
check(
  'real founders are never placed with fixtures (D56)',
  (await one(`select app.placement_ok('${dmLo}', '${fxGroup}') as ok`)).ok === false,
);
const benGroup = (await one(`select group_id from memberships where user_id = '${ben}' and left_at is null limit 1`)).group_id;
check(
  'fixtures are never placed with real founders (D56)',
  (await one(`select app.placement_ok('${fx}', '${benGroup}') as ok`)).ok === false &&
    (await one(`select app.placement_ok('${fx}', '${fxGroup}') as ok`)).ok === true,
);

// Broadcast DM (admin hermannjaryd@gmail.com only).
check(
  'non-admin cannot preview broadcast DM',
  (await errorOf(as(dmLo, `select public.admin_broadcast_preview()`))) === 'not_admin',
);
await db.exec(`update profiles set is_admin = true where id = '${dmLo}'`);
check(
  'other admin email cannot preview or send broadcast DM',
  (await errorOf(as(dmLo, `select public.admin_broadcast_preview()`))) === 'not_admin' &&
    (await errorOf(as(dmLo, `select public.admin_broadcast_dm('nope', '[]'::jsonb)`))) === 'not_admin',
);
await db.exec(`update profiles set is_admin = false where id = '${dmLo}'`);

const bcBefore = (await as(jaryd, `select public.admin_broadcast_preview() as r`))[0].r;
const bcMediaPath = `00000000-0000-0000-0000-000000000001/${jaryd}/announcement.jpg`;
const bcSent = (
  await as(
    jaryd,
    `select public.admin_broadcast_dm('Big update for everyone!', '[{"kind":"image","path":"${bcMediaPath}","mime":"image/jpeg","width":800,"height":600}]'::jsonb) as r`,
  )
)[0].r;
check(
  'broadcast DM delivers to every real non-banned user and excludes fixtures',
  bcSent.recipient_count === bcBefore.recipient_count &&
    bcSent.recipient_count > 0 &&
    Number(
      (
        await one(
          `select count(*) as n from dm_messages where sender_id = '${jaryd}' and body = 'Big update for everyone!'`,
        )
      ).n,
    ) === bcSent.recipient_count &&
    Number(
      (
        await one(
          `select count(*) as n from dm_messages m join dm_threads t on t.id = m.thread_id where m.body = 'Big update for everyone!' and (t.user_a = '${fx}' or t.user_b = '${fx}')`,
        )
      ).n,
    ) === 0,
);
const dmLoThread = (await one(`select app.dm_thread_between('${jaryd}', '${dmLo}') as id`)).id;
check(
  'broadcast DM creates/unhides a regular DM thread and enqueues a dm push',
  !!dmLoThread &&
    (await one(`select hidden from dm_participants where thread_id = '${dmLoThread}' and user_id = '${dmLo}'`)).hidden ===
      false &&
    Number(
      (
        await one(
          `select count(*) as n from app.push_outbox where user_id = '${dmLo}' and event = 'dm' and body like '%Big update for everyone!%'`,
        )
      ).n,
    ) >= 1,
);
const bcCopyId = (
  await one(
    `select id from dm_messages where thread_id = '${dmLoThread}' and sender_id = '${jaryd}' and body = 'Big update for everyone!' limit 1`,
  )
).id;
const delPaths = (await as(jaryd, `select public.delete_dm('${bcCopyId}') as p`))[0].p;
check(
  'deleting one recipient copy of a broadcast DM keeps shared broadcast media intact',
  Array.isArray(delPaths) && delPaths.length === 0,
);
const bcAfter = (await as(jaryd, `select public.admin_broadcast_preview() as r`))[0].r;
check(
  'broadcast history records sent broadcasts for hermannjaryd@gmail.com',
  bcAfter.broadcasts.length === 1 &&
    bcAfter.broadcasts[0].body === 'Big update for everyone!' &&
    bcAfter.broadcasts[0].recipient_count === bcSent.recipient_count,
);

// Public profile invite provenance (inviter + invited builders feed).
const piCode = (await one(`select code from invite_codes where user_id = '${dmHi}'`)).code;
await db.exec(`
  insert into invite_redemptions (code, inviter_id, invitee_id)
  values ('${piCode}', '${dmHi}', '${dmLo}')
  on conflict (invitee_id) do update set code = excluded.code, inviter_id = excluded.inviter_id;
`);
const piInvitee = (await as(tom, `select public.profile_invites('${dmLo}') as r`))[0].r;
const piInviter = (await as(tom, `select public.profile_invites('${dmHi}') as r`))[0].r;
check(
  'profile_invites returns inviter for the invitee and invited builders feed for the inviter (no MRR)',
  piInvitee?.invited_by?.id === dmHi &&
    piInviter?.invited_count >= 1 &&
    piInviter.invited.some((x) => x.id === dmLo && x.band_label === '$1–5k' && x.mrr_cents === undefined),
);
await db.exec(`
  insert into invite_redemptions (code, inviter_id, invitee_id)
  values ('${piCode}', '${dmHi}', '${fx}')
  on conflict (invitee_id) do nothing;
`);
const piNoFx = (await as(tom, `select public.profile_invites('${dmHi}') as r`))[0].r;
check(
  'profile_invites hides fixture invitees from real founders (D56)',
  !piNoFx.invited.some((x) => x.id === fx),
);

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll checks (including Broadcast DM & profile invites) passed.');
