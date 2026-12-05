# htg.chat — Implementation Plan

The source of truth for the Hey100 → htg.chat pivot. Read this before working on any htg.chat task, and update the **Progress log** (bottom) when a task lands.

- Product + design spec: [`design/htg/htg-chat-v3-spec.md`](../design/htg/htg-chat-v3-spec.md)
- Design file (37 screens, open in a browser): [`design/htg/htg-chat-v3.html`](../design/htg/htg-chat-v3.html)
- Screen IDs used below (`[G1]`, `[R5]`, …) match the `data-screen-label` on each phone frame and the headings in the spec.

Where this plan and the spec disagree, **this plan wins** (see §1 Decisions). Where both are silent, take the default marked **(default)** and note any change in §1.

---

## Contents

1. Decisions log
2. Product summary
3. Architecture
4. Data model
5. Access rules (SQL)
6. Daily question engine + AI question agent
7. Peek, eavesdrop, credits
8. TLDR pipeline + Ask
9. Notifications
10. Billing (App Store + RevenueCat)
11. Apple App Review compliance
12. App routes + screens
13. Teardown list
14. Phases + tasks
15. Testing + verification
16. Risks + open questions
17. Progress log

---

## 1. Decisions log

| # | Decision | Notes |
|---|---|---|
| D1 | **Question source:** AI adds 2–3 candidates per group per day into the same queue as member submissions. Top-voted wins at cutoff. No votes → best AI candidate. | Replaces spec §2.10 "member top question only". |
| D2 | **AI review:** auto-publish. Admin screen to preview, edit, pin or veto tomorrow's question per group. | |
| D3 | **Repo:** same repo, rebrand to htg.chat, delete all Hey100-only features. | §13 |
| D4 | **Web (Next.js):** marketing + invite landing + share pages + AI/cron API routes. No web app for chat. | Delete `web/app/(app)`. |
| D5 | **Scope:** everything in the spec and design ships. | Phased in §14. |
| D6 | **Invites:** 3 peek credits per friend who joins, any band, no cap, never expire. | Fix `[C5]` copy: drop "3 of 5 invites left" and "you both get a week of Peek". |
| D7 | **Question day:** one timezone per group. Everyone in a group rolls over together at 12am group time. | Replaces spec §2.4 per-user local day. |
| D8 | **Groups at launch:** strict revenue bands, all categories together (`$5–10k · All`). At ≥30 members a band splits by category; categories too small for their own group stay in `$5–10k · Mixed`. | §6.6 |
| D9 | **App Store:** reuse the Hey100 App Store record + bundle ID `com.hey100.app`, display name → htg.chat. | |
| D10 | **Products:** none exist yet; create per §10. | |
| D11 | **AI tab name:** "TLDR" everywhere (design says "Summary" in places; replace). | |
| D12 | **Domain:** keep `hey100.com` for now (auth redirects, universal links). One config constant so it swaps to `htg.chat` later. | §3.4 |
| D13 | **Migrations:** no real users. Reset the database to a new baseline schema; no data migration. | Remote reset needs explicit go-ahead at execution time. |
| D14 | **Voice:** on-device live transcription (iOS Speech framework via `expo-speech-recognition`). Audio never leaves the device and is never stored. | (default) keeps voice out of third-party AI. |
| D15 | **LLM:** Anthropic Claude (already used in `web/lib/coach.ts`). Embeddings: OpenAI `text-embedding-3-small` (key already present) into pgvector. | (default) |
| D16 | **Free chat after answering:** once you answer a day, the composer becomes normal group chat. Non-answer messages on a day follow the same unlock rule as that day's answers. | (default) |
| D17 | **DMs after moving band:** existing DM threads survive a band move; *new* DMs still require a shared group. | Spec §8 "keep DMs". |
| D18 | **Combined group MRR:** sum of exact verified MRR when the group has ≥5 members; below that, sum of band midpoints so no single member's MRR can be reverse-engineered. | (default) |
| D19 | **Usage counters are derived, not stored:** peeks/week, asks/month and category changes/month are counted from their event tables. No counter columns on `profiles`. | Avoids drift and reset jobs. |
| D20 | **Stand-in question publisher until Phase 4:** `app.ensure_today_question` picks an unused (90 days) `question_bank` row matching the group's band/category, called by `group_state` and a 5-minute cron (`htg-publish-questions`). Seeded with 20 starter questions. `rollover_questions` replaces the cron in Phase 4. | Every group needs a question from day one; answer-to-unlock can't be tested without one. |
| D21 | **Admin lives on the website, not in the app.** Moderation (reports queue + actions, block signals, bans, moderation log), question admin (preview/edit/pin/veto), group split proposals and the Jaryd inbox are `web/app/admin/*` pages behind Supabase sign-in + `is_admin`, calling the `admin_*` RPCs. No `app/admin/*` routes. Users still manage their own blocks in the app (Settings → Blocked users), which §11.1 requires. | Jaryd's call: moderation is a desk job, and keeping it out of the binary keeps App Review surface and app code smaller. |
| D22 | **Rollover details (refines §6.3):** an unvoted member submission never wins by default; with no pinned or voted candidate, an admin candidate beats AI, and AI goes by the agent's rank. Rollover still runs lazily from `group_state` (D20's `ensure_today_question`, now queue-aware) plus the 5-minute `htg-rollover-questions` cron; `htg-publish-questions` is gone. Group timezone recompute runs daily at 12:00 UTC and only switches when the old and new zone agree on today's date, so no group skips or repeats a day. | Members' unvoted questions winning would make "top vote wins" feel random; date-safe switching avoids a double or missing question. |
| D23 | **Question agent runs hourly** and fills a group once it is 17:00+ local and has no AI candidates for tomorrow (ahead of the ~18:00 "Suggested" drop). Similarity dedupe uses OpenAI embeddings (cosine ≥ 0.88) when `OPENAI_API_KEY` is set, otherwise word-overlap Jaccard ≥ 0.6, with one regenerate for the dropped slots. The question-drop push goes out once per question between 08:00 and 11:59 user-local (10-minute cron), only to people who can post and haven't answered. | No OpenAI key exists yet; the agent shouldn't wait on it. A window instead of an exact minute survives cron jitter and late sign-ups. |
| D24 | **Admin website rules:** sign-in is the normal htg.chat account (password, magic link with no new sign-ups, or Google) at `/admin`, and every page and action goes through `is_admin` RPCs; the site never uses the service key for admin work. Resolving a report resolves every open report on the same target. Ban also hides the reported content and closes the person's open reports; banned people can't DM. "Remove from group" marks the membership `removed` (no rejoin) and leaves the primary flag so they aren't re-placed. "Re-verify revenue" moves a verified connection to disconnected with the normal grace period and pushes them to Settings. Admins can't ban themselves or the official account. Report alerts: the existing admin push per report, plus an hourly email (`/api/cron/report-alerts`) when reports came in during the last hour and at 20h and 23h if one is still open. | Moderation stays auditable (every action lands in `moderation_actions`), and Apple's 24-hour expectation gets two nudges before it's missed. |
| D25 | **Up to two categories per product.** 16 categories (SaaS, Mobile, AI, Dev tools, E-commerce, Marketplace, Fintech, Health & fitness, Education, Creator tools, Productivity, Newsletter & media, Community, Agency & services, Games, Hardware). The first pick is `products.category` — the primary that alone drives placement, splits and the 2/month change rule. The second (`products.category_2`, optional, never equal to the primary) is display-only and freely editable from Profile → Product; switching the primary to your second category swaps them. | More founders fit a real category without multiplying groups; placement stays one deterministic key. |
| D26 | **Sales are shown, not banded.** `revenue_connections.sales_30d_cents` = subscriptions + one-time sales, net of refunds: Stripe sums successful charges in the last 30 days (needs the *optional* Charges: Read on the key; without it there's simply no sales line), RevenueCat uses the overview "revenue" metric (last 28 days, no new permission). Bands still come from MRR only. Exact sales follow the exact-MRR rule: only the owner sees them unless `show_exact_mrr`. | Founders selling one-off products get a real number on their ticket now, without spiky launch months moving anyone between bands; banding on sales stays an open decision. |
| D27 | **The ladder always shows every band above you in your category.** Bands with no founders yet appear as dimmed locked rows ("No founders here yet", not tappable) until a group exists there. | Early on almost nobody is above you; an empty ladder would hide the core "climb" loop, and the empty rows show where you're headed. |
| D28 | **Dev mode is real data, not a client mock.** Admin accounts (`profiles.is_admin`: hermannjaryd@gmail.com, jaryd3@built.studio) get Settings → Dev mode: simulate a plan (`dev_set_my_plan`), clear today's answer, reset peeks / add credits, and fire triggers (reply to my answer, incoming DM, group activity, group-above answers, weekly TLDR). "Seed test users" calls the admin-only `dev-tools` edge function, which creates founders (@seed.htg.test) who sign in and act through the app's own RPCs, recorded per batch in `dev_seed_batches` (service role only) so each batch, or everything, can be wiped. No "fast-forward to midnight": days roll over on each group's own clock. | A client-side mock would bypass the RLS/RPC gating we most need to test; real rows exercise unlocks, pushes, unread counts and TLDR scope exactly as users will. |
| D29 | **TLDR ships before the AI pipeline.** `tldr_feed` / `tldr_themes` / `my_bookmarks` / `tldr_search` / `tldr_ask` rank and retrieve live in SQL over `app.tldr_days` (your groups + groups above; full text only where `can_read_day`, 140-char teasers above, nothing below; exact MRR only if `show_exact_mrr`). Ask is extractive (Postgres full-text, cited, Member quota enforced) until `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` exist; the nightly job (§8.2) then fills `message_themes` + insights and Ask gains embeddings + a written answer behind the same RPC contract. | Lets the TLDR experience be tested end to end now with the gating in place; the AI parts slot in without changing the client. |
| D30 | **Peek counts: all-time on the group, per day on questions.** The group header chip shows every peek the group has had (`group_state.peeks_total`); each question's page shows that day's peeks (`group_days.peeks`). Never who. Ultimate visits are recorded as free `ultimate` peeks so the counts are honest, and once opened that day the group reads as `peeked_today` (no lock). The [P2] long-press menu keeps Report and Block next to Copy + Bookmark (§11). Answer power on a question = sum of `app.ranked_mrr` over its answerers (band midpoints unless they share exact MRR). | Jaryd's call: today's count is usually zero early on; all-time shows the group is worth peeking at, and question-level counts show which days drew interest. |
| D31 | **htg.chat is invite-only.** New accounts need a valid invite code before `place_me()` (raises `invite_required`); `profiles.access_granted_at` is set by `redeem_invite`, and every account that existed on 2026-11-27 was backfilled. While `app.settings.invite_demo_code` is set (`DEMOHTG`), that is the only valid code and it credits the official account (first admin until one exists). The splash Continue sheet asks for the code first (3 s check, then the inviter's name, product, verified revenue, group and member-since with "You and X will get 3 free peeks"), with "I'm already a member" straight to sign-in. A sign-up that never gave a valid code is deleted (it holds nothing yet), signed out and sent back to the code step. "I don't have an invite code" offers Share to social and Text / WhatsApp Jaryd. | Jaryd's call: keep the first cohort hand-picked while invites seed the network. Clearing the setting switches back to everyone's personal codes. |
| D32 | **Past questions is the third tab** (after Chats, before TLDR). It lists the last 90 days of answered questions across your groups and the groups above you (TLDR scope, `app.tldr_days`; never below), one category chip at a time ("All" = groups open to every category, then your primary category, then the rest), sorted by Most recent / Most answered / Highest power. Each row names its group; locked rows show a lock and a Peek pill, carry only the question, counts, power and answerer faces, and open the group's [P1] peek screen instead of the answers. | Jaryd's call: a cross-group feed of question threads for jumping into topics, and a steady reason to peek upward. |
| D33 | **The crown.** The member with the highest verified MRR in each group gets a pink crown beside their name in that group's chat and threads, in the members list and on their profile. It is ranked on the real `revenue_connections.mrr_cents` even when `show_exact_mrr` is off, and the members list is ordered the same way (no MRR last). Only the crown (`crowned_users`) and the order (`group_member_order`, members and admins only) leave Postgres, never the amounts. Ties go to whoever joined first. | Jaryd's call: status for the top founder in the room. The order hints at relative revenue but never reveals the figure, so `show_exact_mrr` still holds. |
| D34 | **XP.** In the app, combined group revenue and the revenue behind a question's answers are called **XP** and shown per month: "$3,690/m XP", "Combined group XP", sort "Highest XP" (was "power"). A single founder's revenue stays MRR / band. The Past questions tab is renamed **History**; rows you can open fade to charcoal on the right, locked rows don't. | Jaryd's call: XP reads as group status rather than a financial figure. Copy only: columns and RPCs keep `power_cents` / `combined_mrr_cents`. |
| D35 | **Answers get threads, chat gets quotes.** Long-press on an answer offers Reply in thread (no Quote); on a chat message, Quote in chat (no thread); a thread reply seen in the room offers Reply in thread into its parent. `post_message` enforces it (`bad_parent` unless the parent is an answer, `bad_quote` unless the quoted message is chat). Thread replies also post to the group by default (Also send to group starts checked, `p_also_in_group` defaults true) and show in the room with the answer quoted above them and a "replied in thread ›" link; tapping the quote jumps to and flashes the answer (or opens the thread if it isn't loaded). | Jaryd's call: answer discussions stay in threads, everyday chat stays in quotes, and the room still shows the conversation evolving. Existing threads on chat messages stay readable. |
| D36 | **TLDR AI pipeline shape.** Ranking stays live in `tldr_feed` (D29), so the nightly job only tags, embeds, writes insights and marks hot themes; `tldr_items` holds insights only. Group insights read that group's answers and are shown only to its members and Ultimate eavesdroppers; theme insights cross bands, so the model gets counts and subtopics only, never answer text (keeps "nothing from below" true). Ask streams from `/api/tldr/ask` via `tldr_ask_prepare` (scoped retrieval: pgvector + full text, quota) and `tldr_ask_finish` (rebuilds citations from ids the asker can read, recomputes suggestions, counts the ask); the app falls back to SQL-only `tldr_ask` when `EXPO_PUBLIC_WEB_URL` or the AI keys are missing. | Keeps every gate in Postgres while the model only writes prose. |
| D37 | **Share cards render on the web, not on the phone.** `/a/[id]/image` (next/og, the app's Inter + JetBrains Mono) draws the [C4] card at 1080×1080, or 1080×1920 with `?format=story`; `/a/[id]` uses it as the OG image, so X and LinkedIn unfurl the card from the link. The app's Story button downloads the PNG and opens the share sheet. No `react-native-view-shot` (no new native module). Share links and invite links use `EXPO_PUBLIC_WEB_URL`, defaulting to `https://hey100.com` (the universal-link domain). | One renderer for every target; works in the current build. |
| D38 | **18+ only.** Terms and Privacy say htg.chat is for founders aged 18 and over (was 13+ on Hey100). | Revenue verification and business accounts assume adults; avoids under-18 consent rules. Jaryd to confirm, and set the App Store age rating to match. |
| D39 | **htg.chat web runs as its own Vercel project.** Project `htg-chat` (same GitHub repo, root `web`, production branch `v2-htg-chat`) serves `htg.chat` (`www` redirects to apex) with its own env and crons; `hey100` keeps serving `hey100.com` from `main`. `SITE` comes from `NEXT_PUBLIC_SITE_URL` (htg.chat on the new project, hey100.com default). The app's universal-link domain stays `hey100.com` (D12) until a build adds `applinks:htg.chat` and `EXPO_PUBLIC_WEB_URL` moves. `/` keeps serving the existing `landing.html` for now. | Keeps the frozen Hey100 site untouched; a push to `v2-htg-chat` deploys htg.chat. |
| D40 | **Every founder's personal invite code is live (amends D31).** Each account has one `HTG-XXXX-XX` code (no I/O/0/1, enforced by a check constraint), shown in `my_invites` and the Chats header `+` sheet. A personal code works for anyone whose owner has access (not banned, `access_granted_at` set) and credits its owner (D6). `DEMOHTG` keeps working alongside and still credits the official account. Codes match regardless of case, spaces, dashes or the `HTG` prefix. Still invite-only: no code, no placement. | Jaryd: "each founder should have unique code… share their code with others easily and get the peeks in return." Clear `invite_demo_code` to retire DEMOHTG. |
| D41 | **Only placed, paying members invite; both sides get the peeks (amends D6, D40).** A personal code redeems only while its owner has a primary group and an active plan (`app.invite_blocker`: `not_placed` / `no_plan`); `my_invites` returns `blocker` and hides the code until then, and the `+` sheet and `/invite` show a locked state with the reason (See plans for `no_plan`). DEMOHTG is unaffected. When an invite converts (invitee placed + subscribed), the inviter and the invitee each get `invite_peek_credits` (3) ledger credits, same rules as any peek credit; granting at conversion means the invitee can actually use them (peeks need a plan) and throwaway sign-ups earn nothing. | Jaryd, 2026-11-29: "give both"; "only placed, paying members"; keep DEMOHTG. |
| D42 | **htg.chat is the domain (supersedes D12).** App links, share and invite links, legal URLs and the Supabase Site URL use `https://htg.chat`; `EXPO_PUBLIC_WEB_URL=https://htg.chat` in EAS. Universal links claim `htg.chat` and legacy `hey100.com`, and the app-link file claims only `/i/*`. `hey100.com` moved to the `htg-chat` Vercel project and 308-redirects everything to `htg.chat` except the app-link file. The `hey100://` scheme and `com.hey100.app` bundle ID stay. | One public domain; links from older builds keep working. |
| D43 | **App Review revenue key (amends §11.4).** While the Supabase secret `REVIEW_STRIPE_KEY` is set, pasting that exact value on the Stripe key step verifies at a fixed $7.2k ($5–10k) with no key stored (the monthly re-check skips it) and tags the auth user `review_fixture`. No app UI changes. The key goes only in App Review notes (copy in `.env.local`); unset or rotate the secret after approval. | Jaryd, 2026-12-01: reviewers need to get past the revenue step on a new account. Server-side and switchable, so real users can't skip verification once the secret is gone. |
| D44 | **Attachments: photos, video, documents, GIFs (amends §6.5, [G4b]).** The composer `+` opens a WhatsApp-style drawer in group chat, answers, threads and DMs: Camera, Photos, Document (Choose from files / Choose photo or video as an original file), GIF, and a Recent camera-roll grid (photos + videos, multi-select, "Add N"; works without photo access via the system picker). Up to 4 attachments per message. Media rows carry `kind` (`image`/`video`/`gif`/`file`), name, size, duration and a poster for video. Video and files up to 1 GB upload via Supabase TUS resumable uploads (6 MB chunks, progress, cancel); the buckets allow 1 GiB but the project's global upload limit must be raised to match. Videos play inline with sound and go full screen (`expo-video`); documents open in the in-app browser with a share button. GIFs come from GIPHY (rating pg-13, "Powered by GIPHY" shown) and are stored by URL, never re-uploaded; Postgres only accepts `giphy.com` media URLs. Posters share the message's storage policy. Outside an answer a GIF sends on its own. Camera/mic/photos permission strings now mention video. | Jaryd, 2026-12-03: WhatsApp-style drawer with video up to 1 GB, docs, GIFs. Same gating as the message, enforced in RLS on `message_media`/storage. |
| D45 | **Polls in group chat (not DMs, not threads).** A poll is a `chat` message whose body is the question, so visibility, report, block, hide, delete and account scrub all come from the message. `polls` / `poll_options` / `poll_votes` with select-only RLS; writes only through `create_poll`, `vote_poll` (sets your full vote set), `add_poll_option`, `close_poll` (author or admin). 2–12 distinct options (≤100 chars), question ≤300, posting needs today's answer like chat. Settings: allow multiple, allow others to add options, hide voter names (hidden even from the author; counts only), end time (1 hour / 1 day / 3 days / 1 week; enforced server-side, 1 min–31 days). Results come from `poll_results`, which applies the message read rule; voter faces skip blocked pairs but still count. Polls can't be edited. Live via `polls.version` on the group realtime channel. | Jaryd, 2026-12-03: WhatsApp's Create poll. Chips instead of a date picker because no datetime picker module ships in the binary. |
| D46 | **Group notifications: streaming or digest, chosen per group (amends §9).** Each membership has `notify_mode` (`stream` / `digest`); unset defaults to streaming under 6 active founders and digest from 6 up, and [G8] shows the two as selectable cards above Combined group XP with a Recommended tag from the group's size. Streaming pushes every new answer and main-chat message on today's question, collapsed per group while pending; people who can't read the day yet (answer-to-unlock) get "Answered today's question. Answer yours to see it." / "New message…" with no content. Digest (`htg-group-digests`, every 30 min) sends at most every 3 hours, 09:00–20:59 local, once there are 3+ new items since the later of last read / last digest, or 1+ that has waited 2 hours: "4 new answers and 2 messages from Sam, Priya and 2 more". New polls stream to every member in either mode. All three respect group mute and blocks, use the `groups` pref, and are dropped (not held) in quiet hours. The question-drop push now covers every group you're in (title names the group when you're in more than one). Inviters get "Sam used your invite" the moment a code is redeemed, as well as the existing "joined" push once credits land. Jaryd's welcome DM is delivered 3 minutes after sign-up (`app.pending_welcomes`, `htg-welcome-dms` every minute) with one push carrying the first line; opening Message Jaryd earlier delivers it straight away. | Small rooms feel alive only if you hear each answer; big rooms would spam. The gate stays in SQL because the push body is built per recipient with `can_read_day`. An instant DM from the founder reads as automated. |
| D47 | **Tomorrow's queue never starts empty (amends D22, D23).** At rollover, the best runner-up from today's vote (same order as the winner: pinned, votes, member, admin, AI rank) is copied into tomorrow's queue with fresh votes and `carry_over = true`; with no runner-up, a bank question goes in as htg.chat. It shows as "<byline> · from yesterday". Carried rows don't count as the agent's AI candidates (it still adds 3 at 17:00 local) or as their author's one ask for the day. | Opening Questions in the morning showed an empty queue until the agent ran at 17:00. |
| D48 | **Bounties: cash for bringing in verified founders (design `htg.chat Bounties.html`, B0–B6).** Behind the PostHog flag `bounties` (on for `is_admin` people only at first; the app sets that person property), with `app.settings.bounties_enabled` as the server kill switch. Admins post bounties per **band only** (no sub-band ranges; never pre-revenue or $0–1k) and optional category, with a base reward, slots and an end date. A founder **accepts** (agree to terms; listed on "Who's on this" by default, can turn off), which locks the price and sends Jaryd's DM (GIF, pointers, their link). Accepters need: can invite (D41: placed + paid plan), verified revenue, ≤ 3 active accepts; no account-age rule (dropped 2026-12-04). Only codes redeemed **after** the accept count (no retroactive claims); each invited founder can earn one bounty, ever. A **claim** is reserved when the invitee is verified through Stripe or RevenueCat (not GitHub, not the review fixture) in the bounty's band and category, on **any paid plan**, with a slot and monthly budget left. Amount = locked price × plan multiplier (`bounty_plan_multipliers`, default Member 0.25, Pro 1, Ultimate 1.5). It **qualifies** after 2 answers on 2 different days within 30 days, and becomes **payable after the invitee's first renewal** (RevenueCat RENEWAL). Refund or expiry before then, a missed window, or a ban voids it. **Budget:** `bounty_monthly_budget_cents` caps the amounts reserved per calendar month ($4,000 at launch, set 2026-12-04); no per-user cap. **Waitlist overlap → review:** a web cron checks the invitee's email against the Neon waitlist; a hit flags the claim for admin review (payable only after approve). **Payouts:** read-only Earnings in the app ("earnings", never a spendable balance); payouts are set up and sent on htg.chat via **Stripe Connect Express** (Stripe-supported countries only), weekly on Monday from $25. **Disclosure:** the invite splash shows "{name} may earn a referral reward." when the inviter has an active accept; Jaryd's DM tells hunters to add #referral to public posts. **Legal** (Apple guidelines, referral terms, tax) is reviewed by Jaryd and the agent together before the flag goes past admins. | Pays for the thing we want (verified, paying, answering founders in thin bands) and nothing Apple forbids (no installs, ratings or reviews). Money rules live in SQL; the flag only hides UI. |
| D49 | **Pending groups: nobody starts alone (amends §6.6).** When `place_me`, a category change or a band move would put a founder in an empty or new group, that group is created `pending` (`groups.status`, `opened_at`) and the founder goes on `app.group_waitlist` (not a membership: no read/post, not counted by RLS or `can_read_day`). They're placed in the nearest open, non-empty group at or below their band (same band first; own category, then Mixed, then All; never above), which counts as placed for the paywall and D41. The group opens when `group_open_min_members` (3) founders are waiting, inside the placement call or via the 5-minute sweep in `htg-rollover-questions`; waiters get it as their primary, keep the holding group as a secondary they can leave, and get a `group_open` push (groups pref). If no open group exists at or below the band, the group opens with just them, as before. Opened groups never close. A band move replaces the wait and drops secondary groups above the new band. `.htg.test` accounts skip the wait so seeding works. Chats shows a locked "(pending)" row (tap: "Waiting for N more founders. We'll let you know when it opens."); onboarding shows "You unlocked the … group" and "In the meantime, join …". | Jaryd, 2026-12-04: early on, a founder alone in a higher band shouldn't land in an empty room; we control when a room opens. |
| D50 | **Introductory offers + bounties pay on the first full-price renewal.** Intro offers (e.g. Pro at a big discount for 3 months, pay as you go) are configured per plan in App Store Connect; the paywall shows them only when RevenueCat says the user is eligible ("$X/mo · 3 months, then $18", and the auto-renew line names both prices). The RevenueCat webhook records a RENEWAL whose `period_type` is INTRO or TRIAL as `RENEWAL_INTRO`, so a bounty only becomes payable after the invitee's first renewal at full price. | Jaryd wants critical mass early; without the rule a $1,500 bounty could pay out after an invitee spent about $10. |
| D51 | **Starting a DM needs Pro or Ultimate and a shared group.** `open_dm` raises `dm_needs_pro` when a Member tries to open a new thread with someone in their group; the app shows a toast "Upgrade to Pro or Ultimate to connect directly with founders." with a See plans action. A new thread is still a request the other founder accepts. Members can reply to requests sent to them and keep existing threads (any paid plan, per `can_dm`). The Jaryd DM stays open to every plan (§11). | DMs are a Pro reason to upgrade; replying stays free so a Member never strands an incoming request. |
| D52 | **The pending group shows who's waiting (amends D49).** Tapping the Chats "(pending)" row opens a sheet instead of a toast: the group name, avatars of the founders waiting for it (you included; name and avatar only, never MRR), dashed slots for the N still needed ("N more needed until unlocked"), "In the meantime, you're in the X group chat." and a button to that group. The row uses the yellow unlock glyph with a yellow ring. `my_pending_group` returns `waiting` and `holding`. | Jaryd, 2026-12-04: make the wait feel like a room filling up, not a dead end. |
| D53 | **Peek Pool (built behind PostHog `peek_pool` + server `peek_pool_enabled`; design `htg.chat Earn Cash (2).html`, Entry, E1–E6, WR1–WR2): founders earn when paying members peek the answers they wrote.** **Money:** each paying peeker's net subscription revenue for the month (after Apple's cut, from RevenueCat events) × the pool share (`peek_pool_pct`, hard cap 50% in Postgres) is spread over the group-days they read that month; that sum, plus admin boosts (per group or whole month), is the group's monthly pool. **Units:** every peek on a day's question is one unit for each answer on that day (eavesdroppers count 2×); a member's share = their units ÷ the units of all eligible members in the group. Units on answers by members who aren't eligible are re-split to eligible Pro/Ultimate members (never kept by htg.chat), and those members see "You could have earnt $X" with an upgrade CTA. No per-person cap. **Eligible per group:** on Pro or Ultimate now, 10 answers in that group, and at least one subscription renewal; units count from the moment you're eligible (not retroactive). Peek Pool shows the 3-step checklist. On becoming eligible, an automatic Jaryd DM ("You just became eligible for Peek Pool, well done!" + how it works + a deep-link card to Earn → Peek Pool). **Older answers keep earning:** reading any past day (Ultimate history, eavesdroppers, the History tab) records a unique read per user/group/day, so popular threads earn in the month they're read. **UI:** one Earn tab (Bounties default / Peek Pool / Payouts) replaces the Bounties tab; first tap on Peek Pool shows the explainer; pool chip in the group header and "N founders peeked…" banner; per-message peeks · eavesdrops · +$ on your own answers only; who-peeked chart by peeker band (never who) + history; Your share → earnings by answer; Payouts lists bounties and monthly pools together. Weekly recap card in group chat + weekly push (new members, combined XP, peeks in, group earnings, and "You could have earnt X" + Upgrade for Members). Paywall Pro and Ultimate rows: "Eligible for Peek Pool earnings". **Payouts:** monthly close on realised revenue through the bounty rails (Stripe Connect, Mondays, $25 minimum, balances roll over, never spendable in the app). Only the owner sees their earnings. Behind a PostHog flag + server kill switch. **Settled 2026-12-05:** share 30%; the renewal must be at full price (intro/trial renewals don't count); htg.chat absorbs refunds that land after a payout; Pro can spend 1 peek on any past day above (Ultimate past-day reads are recorded free); explainer copy "Up to 50% comes back". | Jaryd, 2026-12-05: a creator-style reason to answer well in groups people peek into. Per-peeker money means nobody extracts more than their own subscription, so peek rings can't profit. |

---

## 2. Product summary

Founders verify revenue (Stripe restricted key, RevenueCat v2 secret key, or GitHub commits for pre-revenue), set up a personal profile and a product, and get placed in a group for their revenue band. Each group gets **one question a day**. You must answer that day's question to read that day's answers (text or live voice-to-text, plus images). After answering, the room is a continuous group chat with threads, reactions, quotes, bookmarks and DMs to fellow members.

Groups in higher bands are visible but locked. **Pro** can **Peek** (read-only, today only, up to 2 bands above, 3/week + invite credits). **Ultimate** can peek anywhere above with full history and **Eavesdrop** (follow a higher group with alerts; its insights flow into TLDR). **TLDR** is an AI tab: a ranked insight feed across groups plus "Ask anything" over only the content you can access.

Bands: `Pre-revenue · $0–1k · $1–5k · $5–10k · $10–25k · $25–50k · $50k+` (monthly).
Categories: `SaaS · Mobile app · AI · Dev tools · E-com` (extendable table).
Plans: Member $5 · Pro $18 (default selection) · Ultimate $39. Hard paywall after placement.

---

## 3. Architecture

### 3.1 Components

| Layer | What runs there |
|---|---|
| **iOS app** (Expo 54, expo-router, React Query, Supabase JS) | All UX. Talks to Supabase directly (RLS + RPCs) and to the web API for AI. |
| **Supabase Postgres** | Schema, RLS, `security definer` RPCs for every gated action, pg_cron for DB-only jobs, Realtime for chat, Storage for avatars / product icons / message media, pgvector for embeddings. |
| **Supabase Edge Functions (Deno)** | `revenue-verify` (Stripe/RevenueCat/GitHub; refactor of `listing-connect`), `revenue-recheck` (monthly), `revenuecat-webhook`, `sync-plan`, `register-push`, `send-push`. |
| **Next.js on Vercel (`web/`)** | Marketing + `/i/[code]` invite landing + `/a/[shareId]` share pages + legal pages. API: `/api/tldr/ask`, `/api/cron/question-agent`, `/api/cron/tldr-nightly`, `/api/cron/tldr-week`, `/api/admin/*`. |
| **Third parties** | Anthropic (questions, tagging, summaries, Ask), OpenAI (embeddings, optional text moderation), RevenueCat (billing), OneSignal (push), PostHog (analytics), Stripe / RevenueCat / GitHub APIs (verification, read-only). |

### 3.2 Why AI lives in `web/` and not edge functions
Claude streaming, prompt code and the Anthropic key are already in `web/lib/coach.ts`; Vercel Cron gives scheduled AI jobs with longer timeouts. Web routes authenticate the caller with the Supabase JWT (`Authorization: Bearer`) and use a service-role client server-side. Cron routes require `CRON_SECRET`.

### 3.3 Job schedule

| Job | Where | Schedule | Does |
|---|---|---|---|
| `app.rollover_questions()` | pg_cron | every 5 min | For each group whose local date advanced, publishes today's `daily_questions` row from the queue winner (§6.3). |
| `question-agent` | Vercel Cron → `/api/cron/question-agent` | hourly | For each group whose local time is ~6pm and has <3 AI candidates for tomorrow, generates candidates (§6.4). |
| `app.enqueue_question_pushes()` | pg_cron | every 15 min | Queues the 8am "question drop" push per user (§9). |
| `tldr-nightly` | Vercel Cron | 01:00 UTC | Tag, embed, rank, summarise, hot themes (§8.2). |
| `tldr-week` | Vercel Cron | every 3 h | Refresh "Week" rank scores + new-answer embeddings. |
| `app.split_groups()` | Vercel Cron `/api/cron/group-splits` (pg_cron unconfirmed) | daily 09:00 UTC | Band/category splitting (§6.6). Runs as a proposal; admin confirms (default). |
| `app.recompute_group_tz()` | pg_cron | weekly | Group timezone = mode of member timezones; takes effect at the next rollover. |
| `revenue-recheck` | Vercel Cron `/api/cron/revenue-recheck` (06:00 UTC) → edge fn | daily, each user re-checked every 30 days | Band moves, disconnect grace (§8 of spec). |
| `app.flush_push_outbox()` | existing | existing | Already in repo; reuse. |

### 3.4 Config constants
- `src/lib/config.ts`: `APP_NAME = 'htg.chat'`, `PUBLIC_DOMAIN = 'hey100.com'` (D12), `OFFICIAL_USER_ID` (Jaryd), plan prices for display only (real prices come from RevenueCat offerings).
- `app.config.ts`: name `htg.chat`, keep `slug`, `scheme`, `BUNDLE_ID`, `DOMAIN` as is for now. Add `NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription`, keep photo library strings.
- Thresholds live in a single `app.settings` table (key/value) so they can be tuned without a deploy: `split_min_members=30`, `category_min_members=8`, `cohort_max_members=80`, `pro_peeks_per_week=3`, `pro_peek_band_range=2`, `member_asks_per_month=5`, `invite_peek_credits=3`, `answer_edit_minutes=15`, `category_changes_per_month=2`, `disconnect_grace_days=7`, `ai_candidates_per_day=3`.

---

## 4. Data model

New baseline migration `supabase/migrations/<ts>_htg_baseline.sql`. Old migrations move to `supabase/migrations_hey100_archive/` (kept for reference, not applied). All tables RLS-enabled; writes go through RPCs unless trivially owner-scoped.

### 4.1 Reference
```
bands(id text pk, label, min_cents int, max_cents int null, midpoint_cents int, sort int)
  -- pre_revenue(0,0) · b0_1k · b1_5k · b5_10k · b10_25k · b25_50k · b50k_plus(max null, midpoint 7_500_000)
categories(slug text pk, label, sort int, active bool)
app.settings(key text pk, value jsonb)
```

### 4.2 People
```
profiles(
  id uuid pk -> auth.users, name, avatar_path, bio (<=160), socials jsonb {instagram,x,tiktok,substack,linkedin},
  show_exact_mrr bool default false, timezone text, primary_category -> categories,
  plan text check in ('none','member','pro','ultimate') default 'none', plan_expires_at,
  is_official bool, is_admin bool,
  terms_accepted_at, ai_consent_at, onboarding_step text, onboarded_at,
  banned_at, created_at)
products(id, user_id unique -> profiles, name, icon_path, one_liner, url, category -> categories)
category_changes(id, user_id, from_category, to_category, created_at)           -- 2/month rule
notification_prefs(user_id pk, daily_question bool, replies bool, eavesdrop bool, dms bool)
```
Exact MRR is never in `profiles`. Public profile reads go through a view `public_profiles` that exposes `band_id` and `exact_mrr_cents` only when `show_exact_mrr`.

### 4.3 Revenue
```
revenue_connections(user_id pk, provider in ('stripe','revenuecat','github'), status in ('pending','verified','failed','disconnected'),
  band_id, mrr_cents, subscriptions int, commits_90d int, github_login, rc_project_id,
  verified_at, last_checked_at, below_band_since date, grace_until timestamptz, error text)
revenue_secrets(user_id pk, provider, secret_ciphertext)  -- service role only; reuse app_connection_secrets pattern
revenue_checks(id, user_id, provider, mrr_cents, band_id, checked_at)          -- history for band moves
```
RLS: owner can select their own `revenue_connections` (that's the only place exact MRR is client-visible, for `[O5]`); nobody can select `revenue_secrets`.

### 4.4 Groups
```
groups(id, band_id, category null (null = all/mixed), kind in ('band_all','category','mixed'), cohort int default 1,
  parent_group_id null, timezone text default 'America/New_York', status in ('active','archived'),
  created_at, split_at)
memberships(user_id, group_id, is_primary bool, joined_at, left_at null, muted bool, last_read_at, pk(user_id, group_id))
group_stats  -- view: member_count, combined_mrr_cents (D18), avg_mrr_cents, growth_pct_month, answers_today, peeks_today
group_split_proposals(id, band_id, source_group_id, plan jsonb, status in ('proposed','applied','dismissed'), created_at)
```
`unique(user_id) where is_primary and left_at is null` — exactly one primary group.

### 4.5 Questions
```
daily_questions(id, group_id, question_date date, text, theme, source in ('member','ai','admin','bank'),
  candidate_id null, asked_by_user_id null, published_at, unique(group_id, question_date))
question_candidates(id, group_id, for_date date, text, theme, source in ('member','ai','admin'),
  author_user_id null, ai_rationale text, ai_run_id null, status in ('open','picked','vetoed','expired'),
  pinned bool, hidden_at, created_at)
  -- unique(group_id, for_date, author_user_id) where source='member'   -- one member submission per day
question_votes(candidate_id, user_id, created_at, pk(candidate_id, user_id))
question_bank(id, text, theme, min_band, max_band, categories text[], used_count)   -- cold start + fallback
ai_runs(id, kind in ('question_agent','tldr_tag','tldr_summary','tldr_ask'), group_id null, model, input_tokens,
  output_tokens, status, error, created_at)                                           -- cost + debugging
```

### 4.6 Messages
```
messages(id, group_id, author_id, day_question_id -> daily_questions,   -- the day bucket the message belongs to
  kind in ('answer','chat','thread_reply','system'),
  parent_id null (thread), also_in_group bool, quoted_message_id null,
  body text, answered_late bool, created_at, edited_at, deleted_at, hidden_at, hidden_by)
  -- unique(author_id, day_question_id) where kind='answer'  -- one answer per user per day
message_media(id, message_id, kind in ('image','video','gif','file'), path null (gif), mime, width, height, sort,
  name, size_bytes, duration_ms, poster_path, url, preview_url, giphy_id)   -- D44
polls(id, message_id unique, group_id, author_id, allow_multiple, allow_add_options, hide_voters, ends_at, closed_at, version)  -- D45
poll_options(id, poll_id, body, added_by, sort)  poll_votes(poll_id, option_id, user_id, pk(option_id, user_id))
reactions(message_id, user_id, emoji, created_at, pk(message_id, user_id, emoji))
bookmarks(id, user_id, message_id, snapshot jsonb, created_at, unique(user_id, message_id))
  -- snapshot = {question_text, question_date, group_label, band_id, author_name, author_product, body, parent_body?}
answer_shares(id, message_id, user_id, show_identity bool, created_at)        -- backs /a/[id] share pages
```
A late answer is inserted with the past `day_question_id` and `answered_late = true`; the client sorts by day bucket then `created_at`, so it sits in that day's section.

### 4.7 DMs
```
dm_threads(id, user_a, user_b, is_official bool, status in ('request','active'), created_by, created_at, unique(least, greatest))
dm_participants(thread_id, user_id, last_read_at, muted bool, hidden bool, accepted_at)
dm_messages(id, thread_id, sender_id, body, quoted_message_id null, quote_snapshot jsonb, created_at, deleted_at, hidden_at)
dm_media(id, dm_message_id, same columns as message_media)   -- D44
dm_reactions(dm_message_id, user_id, emoji)
```
First DM from someone you haven't messaged lands in **Requests** until you reply or accept (Chats filter chip). The Jaryd thread is created at sign-up with `is_official`, pinned, can't be hidden, can be muted. Reuse the admin inbox (`AdminInbox.tsx`, `admin_dms` pattern) for Jaryd's replies.

### 4.8 Peek / eavesdrop / invites
```
peeks(id, user_id, group_id, question_date, source in ('weekly','credit','ultimate'), created_at, unique(user_id, group_id, question_date))
peek_credit_ledger(id, user_id, delta int, reason in ('invite','spend','admin'), invite_redemption_id null, peek_id null, created_at)
eavesdrops(user_id, group_id, alerts bool, created_at, pk(user_id, group_id))
invite_codes(code pk, user_id unique, created_at)                 -- HTG-XXXX-XX
invite_redemptions(id, code, inviter_id, invitee_id unique, joined_at, credits_granted int)
```
`joined_at` = invitee completed placement **and** has an active plan; credits are granted then (prevents farming with throwaway sign-ups).

### 4.9 Safety + moderation
```
user_blocks(blocker_id, blocked_id, created_at, pk)               -- keep existing shape
reports(id, reporter_id, target_type in ('user','message','dm_message','group','question'), target_id,
  subject_user_id, reason in ('spam','fake_revenue','harassment','sharing_outside','other'), note,
  status in ('open','actioned','dismissed'), action text, resolved_by, resolved_at, created_at)
moderation_actions(id, admin_id, action in ('hide_message','hide_question','remove_from_group','ban','unban','reverify_revenue'),
  target_type, target_id, report_id null, note, created_at)
```

### 4.10 TLDR
```
themes(slug pk, label, color, sort)                                -- Pricing, Hiring, Channels, Retention, Fundraising, Tooling, Product, Ops, Burnout…
message_themes(message_id, theme, subtopic, confidence, pk(message_id, theme))
message_embeddings(message_id pk, embedding vector(1536), model, created_at)   -- answers + thread replies
tldr_items(id, kind in ('top_question','top_answer','group_insight','theme_insight'), period in ('week','all'),
  group_id null, theme null, daily_question_id null, message_id null, text, rank_score numeric,
  participant_mrr_cents bigint, source_message_ids uuid[], period_start, period_end, created_at)
theme_stats(theme, period_start, period_end, answer_count, group_count, hot bool)
tldr_conversations(id, user_id, created_at)
tldr_asks(id, conversation_id, user_id, question, answer, citations jsonb, created_at)   -- asks/month counted here
```

---

## 5. Access rules (SQL)

All in `app.` schema as `stable security definer` functions, used by RLS policies and RPCs. Never re-implemented on the client; the client calls `my_group_state(group_id)` / `my_entitlements()` to render.

```
app.group_today(g)                       -> date in g.timezone
app.is_member(u, g)                      -> active membership, not banned
app.has_answered(u, dq)                  -> answer exists (deleted answers still count; deleting doesn't re-lock)
app.has_answered_any_today(u)            -> answered today's question in any of u's groups
app.band_rank(band_id)                   -> sort int
app.bands_above(u, g)                    -> band_rank(g.band) - band_rank(u primary band); >0 means above
app.peeks_used_this_week(u)              -> count(peeks where source='weekly' and created_at >= Monday 00:00 in u.timezone)
app.peek_credits(u)                      -> sum(peek_credit_ledger.delta)
app.can_read_day(u, g, dq) =
    is_member(u,g) ? has_answered(u,dq)
  : bands_above(u,g) > 0 and has_answered_any_today(u) and (
        plan(u)='ultimate'
     or (dq.question_date = group_today(g) and bands_above(u,g) <= 2 and exists(peeks for u,g,today)))
app.can_read_message(u, m)               -> can_read_day(u, m.group, m.day_question) and not hidden and not deleted
app.can_post(u, g)                       -> is_member and plan<>'none' and not banned
app.can_dm(u, v)                         -> v.is_official or shares_active_group(u,v) or existing_thread(u,v); and no block either way
app.can_eavesdrop(u, g)                  -> plan='ultimate' and bands_above(u,g) > 0
```

- Peek allowance is **consumed** only in `start_peek(g)` (RPC): idempotent per (user, group, group_today). Order: Ultimate → free; Pro weekly allowance → `weekly`; else credits → `credit` + ledger `-1`; else error `no_peeks`. Member plan with credits is allowed (Pro range rules).
- Eavesdropping implies full-history read (Ultimate), so `can_read_day` is enough; eavesdrops only drive alerts + TLDR.
- Plan `none` (lapsed / not yet paid): only the Jaryd DM, Settings, profile and paywall are reachable. RLS enforces it for group content too.
- Blocks: `messages` select policy also excludes nothing (blocked users' messages are still returned so the client can collapse them as "Blocked user · show"); DMs and new threads between blocked pairs are rejected in RPCs.
- Peek counters: `group_stats.peeks_today` counts distinct peekers for that group's today. Peekers are never exposed.

RPCs (write paths): `complete_onboarding_step`, `place_me()`, `change_primary_category`, `join_category_group`, `leave_group`, `rejoin_group`, `post_answer(dq, body, media)`, `post_message(g, body, media, parent_id, also_in_group, quoted_id)`, `edit_message` (15-min window for answers), `delete_message`, `react`, `bookmark`, `submit_question`, `vote_question`, `start_peek`, `set_eavesdrop`, `open_dm`, `send_dm`, `accept_dm`, `mute_group`, `mute_dm`, `mark_read`, `block_user`, `unblock_user`, `report`, `redeem_invite`, `delete_my_account`, plus admin RPCs (§11.4).

Every text-accepting RPC runs `app.blocked_phrase(text)` (port of `src/lib/contentFilter.ts`, extended) and rejects on match.

---

## 6. Daily question engine + AI question agent

### 6.1 Lifecycle for one group
1. **Day D, all day:** members submit (1/day) and vote on `question_candidates` with `for_date = D+1`. Voting requires membership; you can't vote your own.
2. **Day D, ~18:00 group time:** question agent adds AI candidates for D+1 (§6.4). They appear in `[R7]` tagged "Suggested" (no author).
3. **Day D, until 23:59:** admin can preview the leader, edit text, pin a candidate (forces win) or veto (`status='vetoed'`).
4. **D+1 00:00 group time:** `app.rollover_questions()` publishes `daily_questions(D+1)`.
5. **D+1 08:00 user-local:** question-drop push (§9).

### 6.2 Queue UI rules `[R7]`
Sorted by votes desc, then created_at. Your own submission tagged. "Asked by …" credit on the published question for member wins. Ties: member submission beats AI; earlier wins.

### 6.3 Winner selection (`rollover_questions`)
`pinned` candidate → highest-voted open candidate with ≥1 vote → top-ranked AI candidate (agent's own ordering) → `question_bank` pick matching band/category not used by this group in 90 days → generic fallback. Every path writes `source` so we can measure AI vs member wins. Losers → `expired`. Idempotent (unique `(group_id, question_date)`).

### 6.4 AI question agent (`/api/cron/question-agent`)
**Goal:** questions that fit each group's band, category and size, keep variance, and drive answers.

**Inputs assembled per group (SQL function `app.agent_context(g)`):**
- Band label, category (or "mixed: SaaS 12, Mobile 9…"), member count, active answerers last 7 days.
- Members' product one-liners (aggregate, no names), up to 40.
- Last 60 days of this group's questions with: theme, answer rate (answers / members), replies, reactions, avg answer length.
- Theme coverage for this group over 14 days (from `message_themes`).
- Top-performing questions from **other** groups in neighbouring bands over 30 days (cross-pollination), with their answer rates.
- Open member submissions for tomorrow (so the agent doesn't duplicate them).

**Prompt contract (Claude, JSON output validated with zod):**
```
{ candidates: [{ text, theme, rationale, expected_answer_rate: 'low'|'med'|'high', novelty_note }] }  // exactly N (setting)
```
Rules in the system prompt: one sentence, ≤140 chars, answerable in 1–3 sentences from personal experience, specific to the band's stage, no yes/no, no questions asking others to reveal exact revenue, no repeat of a theme used in the last 3 days, at most one candidate per theme, small groups (<15) get more personal/easy questions, large groups more specific/tactical.

**Post-filters (server):** content filter; embedding cosine similarity vs. this group's last 90 days of questions and vs. open candidates must be < 0.88 (else drop and regenerate once); insert as `source='ai'` with `ai_rationale`. Log to `ai_runs`.

**Cold start:** groups with no history get candidates from `question_bank` re-ranked by the agent for the band. Seed `question_bank` with ~150 curated questions tagged by theme and band range (Phase 4 task).

**Admin (`/admin/questions` on the website, `is_admin`, D21):** per group, tomorrow's leader + all candidates with votes and rationale; actions Edit, Pin, Veto, Add admin candidate. Also "today" view to fix a published question (edit text only, before 08:00 push).

### 6.5 Answering `[G1]` `[G2]`
- Composer in locked state is the answer field. Voice: tap mic → on-device streaming transcription into the editable text; "● TRANSCRIBING · 0:14"; stop to finish; text stays editable; audio discarded.
- Media: `[G4b]` drawer (camera, photos, document, GIF; poll in chat only), up to 4 attachments (D44); upload to `message-media/{group}/{user}/…` (TUS for video and files) then `post_answer`.
- On success the room unblurs with the reveal animation; realtime subscription starts delivering the day's messages.
- Past day: question divider shows **Answer to unlock** → opens the same panel bound to that `day_question_id`; posts with "answered late · 26 Nov"; no notifications.
- Edit answer for 15 min; delete anytime (`deleted_at`, shown as "Answer removed by author"; bookmarks keep snapshot but render the removed state per spec §7.7).

### 6.6 Group placement + splitting
- **Placement (`place_me`)**: after verification: band from `revenue_connections.band_id`; find active group for (band, user's category) → else (band, mixed) → else (band, all) with < `cohort_max_members`; else create next cohort. Creates primary membership.
- **Split proposal (`app.split_groups`)**: for a `band_all` group with ≥ `split_min_members`: each category with ≥ `category_min_members` primary members gets a new `category` group; everyone else stays in the original, which becomes `kind='mixed'`. Written to `group_split_proposals`; admin applies from `/admin/groups` (default: manual confirm for the first splits, flip a setting to auto-apply later).
- **Applying a split:** move memberships; new groups inherit the parent's timezone and today's question (copy the `daily_questions` row so nobody loses an in-progress day); `parent_group_id` set so members can still open "Earlier in $5–10k · All" history (read rules use the parent group + their answers there).
- **Cohorts:** when any group exceeds `cohort_max_members`, the same mechanism creates `Cohort 2` for new placements; existing members stay.
- **Other-category memberships:** "Join another category" lists same-band `category`/`mixed` groups. Before any split exists, the list is empty with copy "Categories open up as your band grows."
- **Primary category change:** max 2/month from `category_changes`; moves primary membership to the matching group in the band (or mixed/all); confirmation sheet shows "1 of 2 changes left this month".
- **Band changes (`revenue-recheck`)**: up → move primary + celebration screen; down → set `below_band_since`, move after 2 consecutive monthly checks below. Other-category memberships move with the band. Disconnected → `grace_until = now()+7d`, then group access paused (`can_post`/`can_read_day` false, banner in app).

---

## 7. Peek, eavesdrop, credits

- `[R3]` ladder rows come from `my_ladder()`: groups above the user's band, own category first, then others; each row includes today's question, answers today, and the user's state: `peekable | peeked_today | needs_answer | needs_plan | out_of_peeks | beyond_plan(ULTIMATE) | eavesdropping`.
- `[P1]` CTA states map 1:1 to those states (Answer in your group first / Peek / Get unlimited peeks › / Paywall).
- `[P2]` peeking: same group chat component in `readOnly` mode: no composer, long-press limited to Copy + Bookmark, header chip 👁 PEEKING, bottom bar with Eavesdrop button. Pro: today only. Ultimate: full history.
- `[P3]`/`[R11]` eavesdrop: `set_eavesdrop(g, on, alerts)`; pink accents; appears in Chats with pink badge/unread dot; Stop from group info.
- Settings + `[P1]` copy: "2 of 3 this week + 6 invite credits" from `my_entitlements()`.
- Invites `[C5]`: code per user; share link `https://hey100.com/i/{code}`; landing page deep-links to the app (existing universal links + `app/invite/[code].tsx`); code stored at sign-up, redeemed by `redeem_invite`; credits granted when invitee places + subscribes.

---

## 8. TLDR pipeline + Ask

### 8.1 Corpus permissions (enforced in SQL, not prompts)
`app.tldr_scope(u)` returns readable (group_id, day_question_id) pairs: own groups' answered days; peeked groups today; Ultimate: all groups above; eavesdropped groups flagged for pink styling. Higher groups the user can't read contribute **only** `tldr_items` of kind `top_question`, `theme_insight` and answer excerpts ≤140 chars (teasers that route to the peek check). Never DMs, other users' bookmarks, or groups below.

### 8.2 Nightly job (`/api/cron/tldr-nightly`)
1. **Collect** answers + thread replies created since last run (non-hidden, non-deleted).
2. **Tag**: Claude classifies each into 1–3 themes from `themes` + free-form subtopic → `message_themes` (batched, 50 per call).
3. **Embed**: OpenAI embeddings → `message_embeddings`.
4. **Rank** (SQL): per question/answer, `Σ distinct participants' MRR` (exact if `show_exact_mrr`, else band midpoint) × recency decay (Week: 7-day half-life; All time: none) + small reaction/bookmark bonus → `tldr_items.rank_score`, `participant_mrr_cents`.
5. **Summarise**: per group per theme with ≥3 answers in period, Claude writes a 1–2 sentence insight citing message IDs (validated: every cited ID must be in the input set) → `tldr_items(kind='group_insight' | 'theme_insight')`.
6. **Hot**: theme is HOT when week-over-week answer count grows >50% across ≥2 groups → `theme_stats.hot`.

### 8.3 Feed `[R9]` `[R9c]` `[R9b]`
`tldr_feed(tab, theme?, cursor)` RPC applies scope; mixes Top question (higher group → Peek), Top answer, Your group insight, eavesdropped insights (pink); guarantees an "above you" card in the first three. Tabs: All time, Week, Theme (carousel + list → theme feed), Top Q, Top A, Saved (bookmarks). Search covers feed + Saved (Postgres full-text on `tldr_items.text` and bookmark snapshots).

### 8.4 Ask `[R10]` (`/api/tldr/ask`, streaming)
1. Auth JWT → user. Check quota: Member `count(tldr_asks this calendar month) < member_asks_per_month`, else 402 → paywall. Follow-ups count.
2. Embed question → `app.tldr_search(u, embedding, k=24)` (security definer; filters by `tldr_scope`) + top `tldr_items` for aggregate context.
3. Claude answers with a strict format: prose + `citations: [{message_id}]`; server drops citations not in the retrieved set and attaches group band + member name chips.
4. Suggested actions computed server-side: "Ask my group this" (pre-fills `[R7]`), "Peek $10–25k" (if a cited aggregate came from a locked group).
5. Persist `tldr_asks`; history per user only.

---

## 9. Notifications

OneSignal via existing `register-push` / `send-push` / `app.push_outbox`. Permission asked at `[N]`; app works fully without it.

| Push | Trigger | Pref | Respect |
|---|---|---|---|
| Question drop | 08:00–11:59 user-local, one per group whose current question the user hasn't answered (D46) | daily_question | group mute |
| Group activity (streaming) / digest / new poll | answer or main-chat insert today; digest every 30 min; poll insert (D46) | groups | group mute, blocks, answer-to-unlock |
| Invite used / invite joined | code redeemed; invitee placed + subscribed | — | — |
| Reply / reaction to your answer | insert | replies | thread/group mute, blocks |
| DM / DM request | insert | dms | DM mute, blocks |
| Your question was picked | rollover | replies | — |
| Eavesdropped group answered | first 5 answers/day, batched | eavesdrop | eavesdrop alerts toggle |
| Weekly: "Your group was peeked N times" / TLDR digest | Monday 09:00 local | daily_question | — |

Muting: group (from `[G8]`), DM thread (from DM `···`), Jaryd DM (mute only), eavesdrop alerts, plus per-type toggles in Settings. Muted conversations still show unread counts but never push.

---

## 10. Billing (App Store + RevenueCat)

### 10.1 Create in App Store Connect (record `com.hey100.app`)
- Subscription group **htg.chat** with three auto-renewable monthly products (levels, highest first so upgrades are immediate and downgrades apply at renewal):
  1. `htg_ultimate_monthly` — $39 (nearest Apple price point if $39.00 unavailable: $38.99)
  2. `htg_pro_monthly` — $18 ($17.99)
  3. `htg_member_monthly` — $5 ($4.99)
- Localised display names + descriptions matching the paywall benefits; review screenshot of `[PW]` for each.
- Remove `hey100_pro_monthly` from sale (keep record; don't delete).
- No free trial at launch (default). Introductory offers can be added later without code changes.

### 10.2 RevenueCat
- Entitlements: `member`, `pro`, `ultimate`. Attach: Ultimate product → all three; Pro → `member` + `pro`; Member → `member`.
- Offering `default` with packages `member`, `pro`, `ultimate` (custom identifiers). Paywall reads prices from the offering.
- Webhook → `revenuecat-webhook` (existing; rewrite `hasPro` into `planFrom(entitlements)` → highest of ultimate/pro/member/none). `sync-plan` same mapping. Delete the any-entitlement-means-Pro hack from the uncommitted Hey100 work.
- Client `src/lib/purchases.ts`: `planFrom(customerInfo)`, `purchase(packageId)`, restore, manage. Server is the source of truth for gating (`profiles.plan`); client value only drives optimistic UI.

### 10.3 Paywall `[PW]` behaviour
Plan rows (Pro preselected; "Get unlimited peeks" preselects Ultimate), benefits update per plan, Continue → StoreKit → `sync-plan` → land in group (locked). Terms · Privacy · Restore links visible. Also a small **"Not now"** menu (top-right `···`) with Log out and Delete account (§11.2).

---

## 11. Apple App Review compliance

These are **release blockers**. Each has an owner phase in §14 and a check in §15.

### 11.1 User-generated content — Guideline 1.2
Applies to answers, chat, thread replies, DMs, question submissions, profile and product text, and images.
- **Terms acceptance (EULA):** sign-in drawer `[O1b]` requires agreeing to Terms that state zero tolerance for objectionable content and abusive users. Store `terms_accepted_at`; block onboarding until set.
- **Filtering:** `app.blocked_phrase()` on every text RPC (port + extend current list). Optional (default on): OpenAI moderation on answers/messages/DMs/question submissions and on uploaded images before they're visible; flagged items are held (`hidden_at`) and land in the admin report queue.
- **Report:** long-press any message `[G5]` (own group, peeked group, thread, DM) → `[C9]`; Report user from profile `[R8]` and DM `···`; Report group from `[G8]`; Report question from `[R7]` (long-press). Reasons per spec. Reporter sees confirmation; reported content stays visible to others until actioned, hidden for the reporter immediately (default).
- **Block:** from `[C9]` toggle, profile `···`, DM `···`. Effects: blocked user's group messages collapse to "Blocked user · show" for the blocker, no DMs either way, existing thread hidden for the blocker, no pushes from them, they aren't told. Unblock in Settings → Blocked users. Each block also creates a low-priority admin signal (Apple expects the developer to learn about abuse).
- **Act within 24 hours:** new reports push + email Jaryd (admin) via `send-push` and the existing waitlist mailer pattern; `/admin/reports` queue with actions: hide message/question, remove from group, ban (sets `banned_at`, revokes posting and DMs, hides profile), dismiss. Every action logged in `moderation_actions`.
- **Contact:** Support → Message Jaryd + support email on the legal pages and App Store listing.
- **Mute** (asked to keep): group, DM, Jaryd DM, eavesdrop alerts (§9).

### 11.2 Account deletion — Guideline 5.1.1(v)
- Settings → Delete account (red, confirm sheet) **and** reachable from the paywall and from onboarding (sign-in completed but not subscribed), so deletion never sits behind a purchase. **Changed 2026-11-25 (Jaryd's call):** onboarding has no `···` and no delete link; How it works' back arrow signs out, and every step's back arrow walks back toward it. Open risk for App Review 5.1.1(v): someone who can't finish revenue verification has no in-app delete until the paywall. **Changed 2026-11-26 (Jaryd's call):** the paywall has no Log out or Delete account either, so a signed-in, unsubscribed account has no in-app delete at all — likely App Review rejection under 5.1.1(v); revisit before submission (e.g. a Settings-style sheet reachable from the paywall, or let unsubscribed users into Settings).
- `delete-account` edge function (SQL cannot delete storage objects): calls `admin_scrub_user_content(uid)`, which empties the body of every group and DM message the user wrote, sets `deleted_at`, deletes their `message_media`/`dm_media` rows and `revenue_secrets`, and returns the media paths; the function removes those objects plus `avatars/{uid}/` and `product-icons/{uid}/`, then deletes the `auth.users` row (profile, product, memberships, peeks, etc. cascade; `messages.author_id` goes null). Rows are emptied rather than deleted so other people's thread replies and quotes keep their parent; the UI renders them as "Deleted account · message removed". Bookmarks of their messages keep the snapshot and render "Answer removed by author".
- The confirm sheet says subscriptions are managed by Apple and links to Manage Subscriptions (Apple requires telling users the subscription isn't cancelled automatically).

### 11.3 Payments — Guidelines 3.1.1 / 3.1.2
In-app purchase only for plans; no links to external purchase. Paywall shows price, period, what each plan includes, auto-renew note, Terms + Privacy links, Restore. Hard paywall is acceptable because the paywall explains the value and the reviewer can buy in sandbox.

### 11.4 Reviewer access (App Review notes)
Reviewers cannot verify real revenue. Ship a **review account**: pre-created email/password user, `revenue_connections` verified at $5–10k (provider `stripe`, flagged `review_fixture`), placed in a seeded demo group with demo founders, history and questions; plus a seeded higher group for Peek and an eavesdroppable group. Credentials + steps go in App Review notes. Do not ship any in-app "skip verification" path; new reviewer accounts use the server-side review key instead (D43).

Fixture: `npm run seed:review` (idempotent) creates `review@htg.chat` (password `REVIEW_PASSWORD` from `.env.local`, else printed by the script), verified by fixture at $7.2k (no stored key, so the monthly re-check never touches it), placed in the $5–10k group with six founders, today's answers to unlock, threads, reactions, a question queue and three past days, plus founders in the three bands above for Peek and eavesdropping, a private DM and a DM request. Dummies are `@review.htg.test` (manifest `.seed-review.json`); `npm run seed:review:clean` removes them, and `seed:clean` never touches them. Draft App Review notes:

> Sign in with email: review@htg.chat / <password>. htg.chat verifies a founder's real revenue (Stripe, RevenueCat or GitHub), which a reviewer can't do, so this account is already verified and placed in a $5–10k group. You'll start on the subscription screen: any plan can be bought in the sandbox (Pro or Ultimate show Peek and eavesdropping). Then: answer today's question to unlock the group's answers; long-press a message to reply, report or block; open a founder's profile to message or block them; Peek a group above from the ladder in Chats. Delete account: avatar (top right) → Settings → Delete account, available on every plan, including no plan (gear icon on the subscription screen).

### 11.5 Privacy — Guidelines 5.1.1 / 5.1.2
- **Third-party AI disclosure + consent (5.1.2(i)):** before content leaves the device for AI processing, the user gives explicit consent. Add a clear disclosure on `[O2]` How it works (or a short consent card right before the paywall): "Your answers are processed by AI (Anthropic, OpenAI) to pick questions and build TLDR." Store `ai_consent_at`. Because the daily question + TLDR depend on it, consent is required to join a group (default); Settings shows the disclosure again.
- Permission strings: microphone + speech recognition ("Turn your voice into an answer. Audio stays on your phone."; mic also records sound for videos you send), photos (attach photos and videos), camera (profile photo, photos and videos for chats), notifications. No save-to-library or location permission.
- Revenue keys: read-only keys stored in `revenue_secrets`, a table with RLS on and no client grants (service role only; Supabase encrypts the database at rest, there is no column-level encryption), deleted on Disconnect and on account deletion.
- Update App Privacy labels: contact info, user content, financial info (revenue range), identifiers, usage data; tracking: none.
- Update `hey100.com/terms` and `/privacy` (web) for htg.chat: revenue data, AI processors, OneSignal, RevenueCat, PostHog, Stripe/RevenueCat/GitHub read-only access, retention + deletion.

### 11.6 Other
Sign in with Apple stays alongside Google and email (4.8). App works without notifications. "Revenue looks fake" reports route to an admin `reverify_revenue` action.

---

## 12. App routes + screens

```
app/_layout.tsx                    providers, auth gate, plan gate
app/index.tsx                      route by onboarding_step / plan
app/onboarding/
  index.tsx              [O1][O1b] splash + sign-in drawer (terms checkbox)
  how.tsx                [O2]      three rules (+ AI disclosure, D/§11.5)
  you.tsx                [O6]      avatar, name, bio, socials
  product.tsx            [R1]      icon, name, one-liner, link, category
  revenue.tsx            [O3]      Stripe / RevenueCat / GitHub + explainer sheets
  key.tsx                [O4]      paste key (Stripe, RevenueCat + project) / GitHub OAuth
  verified.tsx           [O5]      ticket + show-exact-MRR toggle
  notifications.tsx      [N]
  placed.tsx             [R2]      group, combined MRR, ladder, today's question, blurred replies
app/paywall.tsx          [PW]
app/(tabs)/_layout.tsx             Chats · TLDR
app/(tabs)/chats.tsx     [R3]      filters All/Groups/Private/Requests, Jaryd pinned, groups, DMs, ladder, other categories
app/(tabs)/tldr.tsx      [R9][R9c][R9b]
app/group/[id]/index.tsx [G1][G2][R5][G4b][R6][G5][P1][P2][R11]  one screen, modes: member | peek-locked | peeking | eavesdropping
app/group/[id]/thread/[messageId].tsx  [G6]
app/group/[id]/ask.tsx   [R7]
app/group/[id]/info.tsx  [G8][P3]  (sheet-presented route)
app/group/[id]/members.tsx         all members + search
app/dm/[id].tsx          [C8][J1]
app/u/[id].tsx           [R8]
app/me/index.tsx         [ME]      profile, category change (2/month), activity, your groups (leave/rejoin, join another category)
app/me/edit/about.tsx | product.tsx
app/settings/index.tsx   [SET]     plan, notification toggles, privacy (exact MRR, revenue reconnect/disconnect), support, log out, delete
app/settings/blocked.tsx
app/invite/index.tsx     [C5]
app/invite/[code].tsx              deep-link redemption (exists)
app/tldr/ask.tsx         [R10]
app/tldr/theme/[slug].tsx
Sheets (components): ReportSheet [C9], ShareAnswerSheet [C4], MediaDrawer [G4b], MessageMenu [G5], EavesdropSheet [P3], ConfirmSheet
```

**Admin (web, D21):** `web/app/admin/{page,reports,blocks,users,questions,groups,inbox}` — Supabase sign-in, server-side `is_admin` check, all writes through `admin_*` RPCs.

**Feature folders (new):** `src/features/{onboarding,revenue,groups,answers,chat,questions,peek,dms,tldr,profile,invites,share,safety,billing,push}`. Shared UI stays in `src/components/ui` (Btn, Chip, Field, OptionRow, Sheet, Toast, Segmented, Glass, AppIcon, Avatar). New UI: `Wordmark` (HTG + .CHAT chip with tail), `GroupBubbleCluster`, `QuestionCard`, `DayDivider`, `NewDivider`, `JumpPill`, `LadderCard`, `LockedRoom` (blur), `AnswerPanel` (voice + media), `PlanRow`, `BandBadge`, `ShareCard`.

**Theme:** extend `src/theme/tokens.ts` with the htg functional colours (yellow = yours/today, black+white stroke = above, pink `#FF1C6F` = eavesdrop, `#00FF00`/`#0020A1` = verified/selected; dark chrome `#0E100F/#171A18/#232825/#E8ECE7/#8E968F`; own bubble white/black text, others `#232825`). Fonts: JetBrains Mono 500, Inter, HackerNoon (wordmark). Pixel glyphs from the design assets → `assets/glyphs/`.

**Realtime:** one channel per open group (`messages` + `reactions` filtered by `group_id`), one per open DM, and a user channel for unread counts. Postgres changes still pass RLS, so locked days never stream.

---

## 13. Teardown list

Delete (Phase 1). Check imports with `npm run typecheck` after each batch.

- **Routes:** `app/(tabs)/{apps,discover,feedback,heys,chat}.tsx`, `app/{add-app,browser,feedback-form,match,share,tools,profile,settings}.tsx`, `app/{hey,listing,l,my-app,tool,web,setup,profile,chat,group}/` (group + chat are rebuilt from scratch under new routes; mine old code for reuse first), `app/admin/[userId].tsx` (replaced).
- **Features:** `src/features/{app-page,apps,discover,feedback,heys,loop,marketing,nav,dev,community}`; keep and move `apps/connect/*` → `features/revenue/` and `chat/{Composer,MessageBubble,MessageActions,EmojiTray,useMediaPicker,uploadAttachments,useKeyboardOpen,reactions}` → reuse in `features/chat`. Old onboarding steps → replaced.
- **Data:** `src/data/{mock,prompts}.ts`, old `src/data/repo/*` not used by new features, `src/types/supabase.ts` (regenerate).
- **Edge functions:** `app-metadata`, `engagement-cron`, `waitlist-welcome` (keep its mailer helper if used for report emails); `listing-connect` → refactor into `revenue-verify`.
- **Web:** `web/app/(app)/**`, `web/app/api/{export,listing-coach}`, `web/app/badge`, `web/app/oauth/posthog`, Hey100 marketing pages → replaced with htg.chat marketing. Keep `auth/callback`, `login`, `apple-app-site-association`, `i/` (invites), legal.
- **Scripts:** `verify-loop.py`, `verify-qa.py`, `seed-demo.mjs` → replaced (§15).
- **Assets:** Hey100-only onboarding portraits and alternate icons unless reused (keep icon set; spec reuses it).
- **Hey100 billing changes** (any-entitlement-means-Pro): committed on `main`; replaced on `v2-htg-chat` by §10.

---

## 14. Phases + tasks

Each phase ends with typecheck green, the phase's checks in §15 passing, and a Progress log entry. Phases 1–3 are strictly ordered; 4–7 can overlap once 3 lands.

### Phase 0 — Prep (½ day)
- [x] Commit outstanding Hey100 work on `main` (3f6689a); all htg work happens on branch `v2-htg-chat`.
- [x] Create App Store products + RevenueCat entitlements/offering (§10) — Jaryd.
- [ ] Env: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` on Vercel; RevenueCat keys; OneSignal unchanged.
- [ ] Enable `vector` and confirm `pg_cron`, `pg_net` on the Supabase project. (2026-11-27: `vector` is on, since the embedding tables migrated. `pg_cron` is no longer needed: question agent, report alerts, TLDR, splits and revenue re-check all run on Vercel Cron. Still confirm `pg_net` and that `app.push_config.function_url` / `drain_secret` are set, or pushes queue but never send.)

### Phase 1 — Teardown, schema, shell (2–3 days)
- [x] Delete per §13; move reusable chat + connect code.
- [x] Archive old migrations; write the baseline (§4) + access functions (§5) + RLS + seed reference data (bands, categories, themes, settings, Jaryd official profile). Split into seven `20261125150*_htg_*.sql` files; validated by `npm run db:check`.
- [x] Reset database (**needs explicit go-ahead**), `npm run db:types`.
- [x] App shell: rebrand name, tokens, fonts, Wordmark, Chats/TLDR tabs, auth + plan gates, empty states.
- **Done when:** app boots to splash, signs in with Apple/Google/email, lands on an empty Chats tab behind the gates.

### Phase 2 — Onboarding, verification, placement, paywall (3–4 days)
- [x] `[O1]`/`[O1b]` with Terms acceptance; `[O2]` with AI disclosure + consent.
- [x] `[O6]` profile, `[R1]` product (avatar + product icon upload, socials chips).
- [x] `revenue-verify` edge fn: Stripe restricted key MRR (30d), RevenueCat v2 key + project select, GitHub OAuth commits; band mapping; `revenue_secrets`.
- [x] `[O3]` `[O4]` `[O5]` with inline errors, explainer sheets, show-exact-MRR toggle.
- [x] `[N]` notifications (OneSignal register).
- [x] `place_me()` + `[R2]` placement screen (combined MRR, ladder strip, today's question, blurred teaser).
- [x] `[PW]` three-tier paywall + RevenueCat purchase/restore + webhook/sync-plan plan mapping + `···` menu with Log out / Delete account.
- [x] Jaryd DM thread + welcome messages created on sign-up.
- **Done when:** a fresh account can go splash → paid → lands in its group (locked) in sandbox, and can delete itself from the paywall.

### Phase 3 — Group chat core (5–7 days)
- [x] Group screen member mode: yellow header, pinned question card, day dividers, NEW divider + "N new ↓", continuous scroll-back, blurred locked days with **Answer to unlock**.
- [x] Answer panel: text, on-device live transcription (`expo-speech-recognition`, dev build), media drawer `[G4b]`, Post, reveal animation, late answers, 15-min edit, delete.
- [x] Post-answer chat composer, threads `[G6]` (with "Also send to group"), quotes, reactions, bookmarks, long-press menu `[G5]`.
- [x] Realtime + read cursors + unread counts.
- [x] Group info `[G8]` (stats, member preview, all members, invite, mute, leave/rejoin, report group).
- [x] Member profile `[R8]` (answers/questions tabs, message, block/report), own profile `[ME]` + edit flows, primary category change with 2/month limit, Your groups.
- [x] DMs `[C8]`: open from profile/message menu with quoted answer, Requests, mute, block, report, media, reactions; Chats list `[R3]` filters + Jaryd pinned + group bubble cluster.
- [x] Attachments + polls (D44, D45): `+` drawer (camera, photos, document, GIF, Recent grid), video/files to 1 GB via TUS with progress + cancel, inline video, file cards, GIPHY; group polls with live results.
- [x] Safety end-to-end: `[C9]` report (message, DM message, user, group), block/unblock, Settings → Blocked users, content filter on all writes.
- [x] Settings `[SET]`: plan + peeks, notifications toggles, privacy (exact MRR, connected revenue reconnect/disconnect, blocked), support (Message Jaryd, legal, restore), log out, delete account.
- **Done when:** two test accounts in one group can answer, unlock, chat, thread, react, DM, mute, block, report, and delete accounts, with RLS proven (§15.2).

### Phase 4 — Question queue + AI agent + admin (3–4 days)
- [x] `[R7]` queue: submit (1/day), vote, own tag, report question; "Ask the group tomorrow" entry points.
- [x] `rollover_questions` cron + group timezone recompute.
- [x] `question_bank` seed (~150 questions, themed, band ranges).
- [x] `/api/cron/question-agent`: context SQL, prompt, zod validation, similarity dedupe, `ai_runs` logging.
- [x] Admin website (D21, `web/app/admin/*`): `/admin/questions` (preview, edit, pin, veto, add), `/admin/reports` (queue + actions + 24h alert push/email), `/admin/blocks` (block signals), `/admin/users` (ban/unban, reverify revenue), `/admin/groups` (split proposals, apply), `/admin/inbox` (Jaryd DMs). Split *apply* waits for the split generator (see "Group splitting + cohorts" below); proposals can be read and dismissed.
- [x] Question-drop push at 08:00 local; "your question was picked" push.
- **Done when:** a group rolls over at its midnight with a voted member question; with no votes an AI candidate wins; admin can veto before rollover.

### Phase 5 — Peek, ladder, eavesdrop (2–3 days)
- [x] `my_ladder()` ✓, `my_entitlements()` ✓, `start_peek()` ✓, `set_eavesdrop()` ✓, `update_eavesdrop()` / `my_eavesdrops()` ✓.
- [x] Chats ladder section + Other categories + "See all".
- [x] Group screen peek-locked `[P1]` ✓ / peeking `[P2]` ✓ (with Eavesdrop button) / eavesdropping `[R11]` modes ✓ (EAVESDROPPING chip, alert + Summary switches, Read-only · Ultimate); eavesdrop sheet `[P3]` ✓; in-chat ladder carousel in `[R5]` ✓; 👁 peeks chip ✓ (all-time, D30).
- [x] Eavesdrop alerts push ✓; paywall preselect Ultimate from "Get unlimited peeks" ✓.
- **Done when:** plan matrix test (§15.2) passes for none/member/pro/ultimate × answered/not × bands above 1/2/3.

### Phase 6 — TLDR (4–5 days)
- [x] `tldr_scope` (as `app.tldr_days`), `tldr_search`, `tldr_feed` (full-text for now; pgvector with the nightly job).
- [x] Nightly + week cron routes (tag, embed, summarise, hot; rank stays live, D36).
- [x] `[R9]` feed, `[R9c]` themes + theme detail, `[R9b]` saved, search.
- [x] `[R10]` Ask: streaming route, quota, citations → deep links, suggested actions.
- **Done when:** with seeded data the feed shows ranked cards; Ask never cites a message the asker can't open (§15.2 leak test).

### Phase 7 — Share, invites, growth + edge cases (2–3 days)
- [x] `[C4]` share card (web-rendered, D37; 1080×1080 / 1080×1920), identity toggle, X / LinkedIn / IG Story / copy link; `/a/[id]` web page.
- [x] `[C5]` invites: code, share, contacts list (optional; default off — share sheet only), credits on join, `/i/[code]` landing. Personal codes live + Chats header `+` share sheet (D40); placed + paying inviters only, both sides credited (D41).
- [x] Group splitting + cohorts applied end-to-end.
- [x] `revenue-recheck` monthly, band up celebration, band down after 2 months, disconnect grace + paused state.
- [x] Lapsed subscription → paywall, Jaryd DM still available.
- [x] Offline / sending / failed-retry states; empty group "Be the first to answer".
- [x] Bounties (D48): engine, board / accept / My bounties / Earnings behind the `bounties` flag, admin + Stripe Connect payouts on web. Real payouts wait on Stripe Connect setup + legal review.
- [x] Peek Pool (D53): revenue ledger from RevenueCat events, monthly close, per-peeker split to answerers, boosts, earnings per answer + peek chart, Earn tab (Bounties / Peek Pool / Payouts), weekly recap, web admin (pool %, boosts, close), terms section.

### Phase 8 — Launch readiness (2 days)
- [x] Review account + seeded review groups (§11.4).
- [ ] Legal pages, App Privacy labels, permission strings, App Store metadata + screenshots (htg.chat).
- [x] PostHog events for the funnel: onboarding steps, verification result, paywall view/purchase, answer posted (voice/text/media), unlock, peek, eavesdrop, ask, invite.
- [ ] Full §15 checklist on a TestFlight build.

---

## 15. Testing + verification

### 15.1 Tooling
- `npm run typecheck` on every change.
- `scripts/seed-htg.mjs`: creates bands × groups, ~60 fake founders (fake emails), 14 days of questions/answers/threads/reactions, a review account, peek/eavesdrop targets. Idempotent.
- `scripts/verify-access.mjs`: signs in as fixture users and asserts the access matrix through the real API (RLS), not by calling SQL helpers directly.
- `scripts/verify-realtime.mjs`: keep and update (locked days must not stream).

### 15.2 Must-pass checks
- **Unlock:** unanswered today → 0 rows of today's messages via REST and Realtime; answered → rows; late answer unlocks only that day.
- **Peek matrix:** plan × answered-today × bands above × credits, including idempotent re-peek same day and Monday reset in user timezone.
- **TLDR leak test:** Ask and feed for a Member never return message IDs outside `tldr_scope`.
- **DM rules:** can't open a DM with a non-shared-group user (except Jaryd or an existing thread); blocked pairs can't message.
- **Exact MRR:** never present in any response for another user unless they opted in.
- **Apple:** report every content type; block hides content + stops DMs + stops pushes; delete account from Settings, paywall and onboarding removes auth user + storage; Terms acceptance required; AI consent stored before any AI job reads the user's content (jobs skip users without `ai_consent_at`).
- **Billing:** sandbox purchase of each tier, upgrade, downgrade, restore, expiry → paywall.

---

## 16. Risks + open questions

- **Live transcription quality** on-device varies; fallback is server Whisper (`web/lib/coach.ts` already has it) but that is third-party AI processing of voice → covered by AI consent; not live. Decide after a device test in Phase 3.
- **Group timezone (D7)** means members far from the group's timezone get the question at odd local hours; push still lands at 08:00 local. Revisit if groups become very international.
- **Cold start:** strict bands + small user base means tiny groups; question bank + "Be the first to answer" state carry it. Seed data is for testing only and must not ship to production users other than the review fixtures.
- **AI cost:** nightly tagging + summaries + agent per group; `ai_runs` tracks tokens. Batch tagging and use a smaller Claude model for tagging if costs climb.
- **Stripe restricted key UX:** users must create a key with Subscriptions + Invoices read; inline errors must name the missing permission.
- **Apple review of the hard paywall** with revenue verification: mitigated by the review account; budget one rejection round.
- **Open:** whether "Requests" also applies to DMs from fellow group members (default yes for first contact) — confirm when building Phase 3.

---

## 17. Progress log

Add one line per landed task: date · phase · what landed · follow-ups.

- 2026-11-25 · Plan · Plan written; spec + design copied to `design/htg/`. Decisions D1–D19 recorded.
- 2026-11-25 · Phase 1 · Hey100 work committed on `main` (3f6689a); branch `v2-htg-chat` created. Teardown of Hey100 routes, features, edge functions and web app. Seven baseline migrations (old ones in `supabase/migrations_hey100_archive/`); `npm run db:check` applies them to PGlite and runs 22 access checks; `npm run db:types:local` generates `src/types/supabase.ts` from the same local schema until the remote is pushed. `delete-account` edge function. App shell: htg.chat name + permission strings, dark-only theme with functional colour tokens (`htg`, `shift`), HackerNoon wordmark, splash [O1] + sign-in drawer [O1b] (Apple, Google, email), `me()`-driven gates (welcome → onboarding → paywall → tabs), Chats/TLDR tabs with empty states, `···` account menu (Log out / Delete account) on gate screens and Chats. Follow-ups: remote reset + `db push` + `db:types` (needs go-ahead); "I have an invite code" link lands with redemption in Phase 2; push permission prompt moved to the [N] step; splash image and app icon still Hey100 (Phase 8). To reach Chats before Phase 2, set `onboarded_at` and `plan` on the profile by SQL.
- 2026-11-25 · Phase 1 · Remote reset with Jaryd's go-ahead: `supabase db reset --linked` truncated auth and dropped the Hey100 storage policies, then applied the seven htg migrations; `npm run db:types` regenerated from the project; `delete-account` deployed. Follow-ups: `app.push_config` is empty after the reset (set a new `PUSH_DRAIN_SECRET` secret and call `admin_set_push_config` with the `send-push` URL before push work in Phase 2); old functions `engagement-cron`, `app-metadata`, `listing-connect` are still deployed but unscheduled (delete once `revenue-verify` replaces `listing-connect`).
- 2026-11-25 · Phase 2 · Backend (125a2cf): `place_me` / `my_placement`, `admin_record_revenue`, OAuth state RPCs and `admin_set_plan` (keeps hand-granted plans with no expiry through a lapse), pushed to remote; `revenue-verify` (Stripe restricted key, RevenueCat v2 key + project, GitHub OAuth commits), `sync-plan` and `revenuecat-webhook` (shared `_shared/plan.ts`: highest live entitlement of ultimate/pro/member, re-read from RevenueCat REST on every event) deployed and smoke-tested. App: onboarding stack `app/onboarding/{how,you,product,revenue,key,verified,notifications,placed}` on the shift palette with an 8-segment bar and `···` menu on every step; resume point derived from account data (`stepFor`), `onboarding_step` only records the verified and notifications screens; invite code on the splash, checked before sign-in and redeemed after; three-tier paywall with store prices, purchase → `sync-plan` (falls back to waiting for the webhook), Restore, Terms/Privacy and the auto-renew line; RevenueCat now configured and logged in with the Supabase user id. Every client write the flow makes was run against the remote as a real user (grants, storage folders, plan write refused). Follow-ups: set `REVENUECAT_SECRET_KEY` (v2 secret, sk_…) in Supabase secrets — `sync-plan` returns `revenuecat_unconfigured` until then; point the GitHub OAuth app callback at `https://hzlqxemxbiijzwmnfkfm.supabase.co/functions/v1/revenue-verify/github/callback`; create the three App Store products + RevenueCat entitlements/offering (§10); native rebuild for the HackerNoon font; not yet tapped through on a device (no simulator UI on this machine); Jaryd DM + welcome message on sign-up still open.
- 2026-11-25 · Phase 2 · Deleted edge functions `engagement-cron`, `app-metadata`, `listing-connect` (Jaryd's go-ahead). Push drain live: new `PUSH_DRAIN_SECRET`, `app.push_config` set, `send-push` drains (verified 200). `_shared/push.ts` now maps htg events (`question_drop`, `reply`, `reaction`, `question_picked`, `dm`, `dm_request`, `eavesdrop`, `weekly_digest`, `admin_report`) to `notification_prefs`; nothing enqueues yet — triggers land with messages/DMs (Phase 3) and the question drop (Phase 4). `sync-plan` accepts a v2 secret key when `REVENUECAT_PROJECT_ID` is set (v1 key otherwise). Jaryd DM + welcome messages already created by `app.handle_new_user` (Phase 1, covered by db:check); waits on Jaryd signing up as hermannjaryd@gmail.com, which backfills every existing account.
- 2026-11-25 · Phase 3 · Backend (3608cff, pushed): `group_state`, `group_days`, `post_answer` (late answers, media path check, ≤4 images), `post_message` (chat needs today's answer; threads need a readable parent; quotes same group + readable), `edit_message` (15 min), `delete_message` (returns media paths; day stays unlocked), `react`, `toggle_bookmark` (snapshot), `report` (resolves subject, dedupes open reports, pushes admins), `block_user`/`unblock_user` (block signal report), `app.assert_clean` content filter on every write, reporters read their own reports, reply + reaction push triggers (skip self, blocked pairs, muted). D20 stand-in question publisher. 74 db:check checks. App: `app/group/[id]` (yellow header, pinned question, inverted day list with question dividers, blurred locked today, **Answer to unlock** on past days → late answer, NEW divider + jump pill, reveal on unlock, realtime channel, read cursor), composer (answer/chat/thread modes, up to 4 photos, quote context, "Also send to group"), long-press menu [G5] (reactions, thread, quote, bookmark, copy, profile, edit, delete, report, block), `thread/[messageId]` [G6], `info` [G8] form sheet (MRR card, members, invite, mute, report group), `app/u/[id]` [R8] (product, socials, report, block/unblock), Chats lists your groups with member cluster, ANSWER badge, preview and unread count. Client queries verified against the remote as two throwaway users (all paths incl. signed media URLs). Follow-ups: voice transcription needs `expo-speech-recognition` + native rebuild; leave/rejoin group (needs RPC), all-members route, Share as card, Message privately (with DMs), own profile [ME], Settings [SET] + Blocked users, DMs [C8] + Jaryd pinned row in Chats; not yet tapped through on a device.
- 2026-11-25 · Phase 3 · DMs (pushed): `open_dm` (new threads are requests unless one side is official), `send_dm` (quote copies a readable group answer into `quote_snapshot`, media in `{thread}/{uid}/`, replying accepts), `accept_dm`, `react_dm`, `delete_dm`, `my_threads` (other person, last message, unread, request state; blocked pairs drop out), DM push trigger (`dm` / `dm_request`; sign-up welcome messages stay quiet). 88 db:check checks; client paths verified on the remote. App: `app/dm/[id]` (request banner with Accept / Delete / Block, bubbles, photos, reactions, long-press copy/delete/report, `···` mute/report/block), "Message {name} privately" in the message menu opens the DM with the answer quoted, Message button on profiles, Chats filters All / Groups / Private / Requests with Jaryd pinned. RevenueCat: `REVENUECAT_SECRET_KEY` (read-only v2) + `REVENUECAT_PROJECT_ID` set, `sync-plan` verified; app now reads the `htg` offering by name (falls back to current). Follow-ups: RevenueCat entitlements `member`/`pro`/`ultimate` + `htg` offering still to create in the dashboard; DM threads with no shared group stay readable but the Message button errors (D17 as designed).
- 2026-11-25 · Phase 0 · RevenueCat set up (temporary read/write key, revoked afterwards): entitlements `member` / `pro` / `ultimate` attached to `htg_member_monthly` / `htg_pro_monthly` / `htg_ultimate_monthly`; offering `htg` (not current; the app reads it by name) with packages `member`, `pro`, `ultimate`. Webhook renamed htg.chat with a new `Authorization: Bearer …` header; `REVENUECAT_WEBHOOK_SECRET` rotated to match (right secret 200, wrong 401). Old Hey100 entitlement, test store products and `default` offering left as they were. D21: admin tools move to the website. Follow-ups: a sandbox purchase on a device to confirm webhook → `plan`.
- 2026-11-25 · Phase 3 · Profile, settings, membership (pushed): migration `htg_profile` — `leave_group` / `rejoin_group` (leaving ends access, placement unchanged; `place_me` no longer re-places someone who left), `join_category_group` + `joinable_groups` (same-band category/mixed groups), `my_groups`, `change_primary_category` (2/month in the user's timezone; stays put before a split, moves primary otherwise; old group kept readable as `category_change`), products.category locked to that RPC once placed (trigger), `disconnect_revenue` (deletes the key, 7-day grace), `profile_activity`; `place_me` now shares `app.pick_group`. 126 db:check checks; 19 remote checks as throwaway users. App: `[ME]` from the avatar in the Chats header (badge, Preview, product + category, about, revenue, activity, your groups with leave/rejoin and join another category), `me/edit/{about,product}`, `[SET]` (plan + peeks with Upgrade → paywall in closable upgrade mode, manage/restore, notification toggles, exact MRR, revenue reconnect via the onboarding steps with `reconnect=1` / disconnect, Blocked users, Message Jaryd, legal, log out, delete account), `settings/blocked` (unblock), `group/[id]/members` (search), Leave/Rejoin in group info, member profile answer counts + answers you can read, social links fixed for Instagram/TikTok/Substack. Follow-ups: band change after a reconnect doesn't move groups yet (`revenue-recheck`, Phase 6); Questions tab on [R8] waits for the Phase 4 queue; voice transcription + Share as card still open; not yet tapped through on a device.
- 2026-11-25 · Phase 3 · Voice answers (3e817c9): `expo-speech-recognition` 3.1.3 (SDK 54 line) with mic + speech permission strings; `useDictation` (on-device only, live interim text merged onto what was typed, timer) drives the mic inside the composer input and the "● TRANSCRIBING · m:ss" bar with Stop; a build without the module hides the mic. `react-native-onesignal` pinned to 5.3.6: 5.4+ is TurboModule-only and crashed at launch on the old architecture (`onPermissionChanged is not a function`). Native dev build installed on the iPhone 17 Pro simulator (product name is now `htgchat.app`). Media drawer [G4b] is the system photo picker for now. Follow-ups: try dictation on a real device (the simulator's on-device recognizer may be missing); Share as card [C4].
- 2026-11-25 · Phase 4 · Question engine (b6b617c, pushed): migration `htg_questions` — `submit_question` (1/day, 5–140 chars, filter), `withdraw_question`, `vote_question` (toggle; members only, not your own, tomorrow's open queue only), `question_queue` (sorted, your vote, your tag, blocked/banned authors hidden, `closes_at`); queue-aware `ensure_today_question` + `app.rollover_questions` (D22) with "your question was picked" push; `app.recompute_group_tz`; `app.push_question_drops` (D23); website admin RPCs `admin_question_board`, `admin_update_candidate` (pin/unpin/veto/restore/edit), `admin_add_candidate`, `admin_edit_question` (all `is_admin`); service-role agent RPCs `admin_agent_groups`, `admin_agent_context` (aggregates only, no names), `admin_log_ai_run`, `admin_add_ai_candidates` (skips filtered/short); 144 new `question_bank` rows (164 total) tagged by theme, band range and some categories. 147 db:check checks; 10 remote checks as throwaway users including a real rollover. App: `group/[id]/ask` [R7] form sheet (ask box with 140 counter, closes-in countdown, vote pills with optimistic toggle, You / Suggested / htg.chat bylines, long-press to withdraw yours or report a member's), opened from the composer lightbulb and "Ask the group tomorrow ›" under the pinned question, which also shows "Asked by …". Web: `/api/cron/question-agent` (hourly Vercel Cron, `CRON_SECRET`, `?group=` for one group) + `web/lib/questionAgent.ts` (Claude, zod-validated JSON, dedupe, one regenerate, `ai_runs`); ran once against the remote on a throwaway group and produced 3 ranked candidates. `CRON_SECRET` + `SUPABASE_SERVICE_ROLE_KEY` added to Vercel production. Follow-ups: `OPENAI_API_KEY` for embedding dedupe; the cron only runs once this branch's web app is deployed to production; admin website pages next.
- 2026-11-25 · Phase 4 · Admin website (D21, D24): migration `htg_admin` (pushed) — `admin_set_hidden`, `admin_ban_user`, `admin_unban_user`, `admin_remove_from_group`, `admin_reverify_revenue`, `admin_resolve_report` (hide / remove / ban / dismiss, closes every open report on the target), `admin_reports`, `admin_block_signals`, `admin_users`, `admin_groups`, `admin_dismiss_split`, `admin_moderation_log`, `admin_overview` (admin or service role); `can_dm` now refuses banned senders; every action writes `moderation_actions`. 167 db:check checks. Web: `/admin` sign-in (password, magic link, Google; `@supabase/ssr` cookies refreshed in middleware) and pages Today, Reports, Blocks, Users, Questions, Groups, Jaryd inbox (reply as the signed-in account), Log, all server-rendered with server actions; `/api/cron/report-alerts` (hourly email). `next build` clean; checked against the remote with a throwaway admin: every page rendered live data, and a Ban from the reports queue banned the target, moved the report to actioned and logged it. Follow-ups: add `<site>/admin/auth/callback` (today `https://hey100.com`, per `web/lib/site.ts`) to Supabase Auth redirect URLs (magic link + Google); deploy the web app so both crons run; split *apply* lands with the split generator.
- 2026-11-25 · Phase 8 (early) · App icons: htg icon set replaces the 12 Hey100 colour icons. Primary is white with blue (`htg-white-blue.png`); alternates `WhiteBlack` and `GreyBlack` via `expo-alternate-app-icons`. Settings → App icon picks one (saved under `htg.app-icon`, re-applied on launch; an old Hey100 colour icon on a device resets to the primary). Needs a new binary to take effect. Simulator build checked: home screen shows the new primary.
- 2026-11-25 · Phase 8 (early) · App icons swapped for the pixel set: primary white (`htg-white.png`), alternates `Grey`, `BlackGrid`, `Black`; Settings picker shows all four. Simulator build checked.
- 2026-12-01 · Phase 8 · Primary app icon (home screen default and App Store) is now plain black `htg-black.png`; alternates are `White`, `Grey`, `BlackGrid`. Android adaptive background is black. Users who picked the old `Black` alternate fall back to the primary, which is the same icon. Needs a new binary.
- 2026-12-01 · Phase 8 · App Review accounts refreshed: `review@htg.chat` and a new deletion-only `review-delete@htg.chat` (`seed:review` creates both; passwords `REVIEW_PASSWORD` / `REVIEW_DELETE_PASSWORD` in `.env.local`). Re-seeded so today has 5 answers to unlock. Daily questions are created lazily per group-day, so seeded answers only cover the day the seed ran: re-run `npm run seed:review` on the morning of each submission. App Review notes rewritten for htg.chat.
- 2026-12-01 · Phase 8 · Review revenue key (D43): `revenue-verify` accepts `REVIEW_STRIPE_KEY` on the Stripe step and records a fixture .2k verification (no stored key, `review_fixture` metadata). Secret set and function deployed; checked on the remote with a throwaway account (wrong key refused, review key verified at $5–10k, `place_me` placed it, account deleted). `supabase/config.toml` `[inbucket]` renamed to `[local_smtp]` for the current CLI. Follow-up: unset `REVIEW_STRIPE_KEY` after approval.
- 2026-12-02 · Launch infra · Waitlist emails on htg-chat: you now get an alert when someone enters their email (new rows only) and again when they finish the application (`notifyStarted` / `notifySignup`, shared `sendNotify`). `WAITLIST_WELCOME_SECRET` rotated and set on Supabase + htg-chat, so the welcome email to applicants sends again; its copy now names htg.chat. Needs Jaryd: `NOTIFY_RESEND_KEY` + `NOTIFY_TO` on htg-chat (the hey100 copies are unreadable Secrets).
- 2026-11-25 · Phase 2 · Categories (D25): migration `htg_categories` (pushed) adds 11 categories (16 total), `products.category_2` (optional, ≠ primary, swaps when the primary moves onto it) and `profile_cards.product_category_2`; 5 new db:check checks. [R1] drops the "Your category decides…" subtitle, lets you pick up to 2 (numbered chips; first is primary) and wraps the one-liner. Profile → Product edits the second category; Profile shows "Also …" under Category. Follow-up: show the second category on public profiles once `u/[id]` shows the primary.
- 2026-11-26 · Phase 2 · Sales (D26): migration `htg_sales` (pushed) adds `sales_30d_cents` to `revenue_connections` / `revenue_checks`, `admin_record_revenue(…, p_sales_30d_cents)` and `me().revenue.sales_30d_cents`; db:check confirms sales never set the band. `revenue-verify` (deployed) totals Stripe charges for 30 days when the key has Charges: Read, and reads RevenueCat's 28-day revenue. [O4] Stripe steps mention the optional Charges permission; [O5] shows "Sales · last 30 days" under MRR. Follow-ups: existing Stripe keys show no sales until re-pasted with Charges: Read; the monthly re-check should refresh sales too; exposing sales to other members (gated by `show_exact_mrr`) waits for the public profile revenue line.
- 2026-11-26 · Phase 2 · [R2] parity with the design: band in a white sticker chip in the title, 40pt avatars with a white ring, "Above you" ladder (pixel lock, band, founders, combined MRR; your group highlighted in yellow), question as a sticker card, blurred stand-in answers with an answers pill, unlock glyph on "See their answers". Migration `htg_placement_ladder` (pushed): `placement_summary.above` now lists highest band first with `founders` and `combined_mrr_cents` summed from `group_stats` (D18 still applies per group). `formatMrr` handles millions.
- 2026-11-26 · Phase 2 · [R2] fixes: migration `htg_placement_own_mrr` (pushed) — the ladder lists only the 3 bands directly above; your own group's small-group total is your real MRR plus band midpoints for the others (alone = exactly your MRR; before, a lone $0 founder saw the $500 midpoint), with `combined_mrr_estimated` flags shown as "~". Title keeps the comma on the band chip's line. 3 new db:check checks.
- 2026-11-26 · Phase 2 · [PW] polish: no wordmark or `···`; Log out · Delete account moved to the footer (still reachable without paying, §11). Hero "N founders at your level. N founders above you." (migration `htg_founders_above`, pushed: `placement_summary.founders_above` counts every band above); group line shows band · category · combined MRR at 16pt; plan rows carry a tagline; benefits use the pixel check at 17pt with new copy (Member: "Your <band> group chat", "Daily question + full history", "Threads, reactions and DMs", "5 TLDR asks a month").
- 2026-11-26 · Phase 2 · [PW]: avatars and group line replaced by "Join the group chat" under the hero; Log out / Delete account removed from the paywall (Jaryd's call; §11 risk noted).
- 2026-11-26 · Phase 5 (early) · [R3] HTG Ladder: migrations `htg_ladder` + `htg_ladder_empty_bands` (pushed) add `my_ladder()` (groups above you with today's question, answers today and your plan §5 state; your category first, then others; empty bands as placeholders, D27). Chats shows the ladder card plus "Other categories" with See all; rows open the group (locked view until `start_peek()` lands). 3 db:check checks. Chats polish: floating glass tab bar with a sliding yellow tile (Hey100 style, icons only, swipe or tap), white-ringed header avatar, light filter chips with counts, bold Inter group labels, Private / Requests empty states that explain each.
- 2026-11-26 · Phase 3 · [ME] / [R8]: profile header left-aligned (yellow-ringed avatar, white edit button, yellow band pill, outline Preview), pixel cog for settings, category changer is a slide-up sheet. [R8] rebuilt to the design: product card with ↗, coloured social tiles, yellow Message + Share (your own preview keeps the CTA and explains it), Answers / Questions asked tabs with placeholders; Report / Block / Unblock moved to the `•••` menu (§11 still reachable). Migration `htg_profile_questions` (pushed) adds `profile_questions(p_user)`: everything on your own preview, group-mates' open questions, and picked questions from groups above. 3 db:check checks. Jaryd's welcome DM already exists in `handle_new_user`; it appears for everyone once hermannjaryd@gmail.com signs up.
- 2026-11-26 · Phase 3 · polish: [R3] group photo is an iMessage-style cluster in a grey circle (no yellow ring) — other members first, up to 3, bubbles sized to the count, just you when alone; member-count badge only when 2+. Tab bar selected tile is white. [R8] Message button is green.
- 2026-11-26 · Dev · Test data: `scripts/seed-dev.mjs` (`npm run seed:dev | seed:activity | seed:clean`, `--me <email>`, default jaryd3@built.studio). 13 dummy founders (@seed.htg.test, photos, products, verified Stripe revenue) sign in and go through the real RPCs (`place_me`, `post_answer`, `post_message`, `react`, `submit_question`, `vote_question`, `open_dm`, `send_dm`): 6 join your group (5 answer today so you can test answer-to-unlock, threads, reactions, a question queue, 3 locked past days), the rest fill the 3 bands above plus SaaS category groups for the ladder. Tom is an accepted DM, Sara a request; `seed:activity` replies to your answer and DMs you. TLDR rows are seeded for Phase 6. `.seed-dev.json` (gitignored) records seeded groups, days and TLDR rows; `seed:clean` removes all of it. Follow-ups: run `seed:clean` before launch; reuse the cast for the §11 review account. Polish: [R8] social tiles are white icons on charcoal; ladder locks and labels are full white.
- 2026-11-27 · Phase 3 · polish: Chats rows are flat WhatsApp-style rows with hairline dividers and a time stamp (DM unread badge white, group unread yellow; unanswered group shows "Today"); group member count sits inside the cluster as a black badge. Ladder rows show today's question with a white Peek pill (no plan text). Group screen [G1]: dark status bar, black question card inside the yellow header, full-width blurred room with a white "N answers · yours unlocks them" chip, today's divider removed, answering an older day opens the [G2] answer panel over a blurred chat. Composer: white mic, white send arrow (no "Post"). Dictation errors are specific (no mic on the simulator, not allowed, network).
- 2026-11-27 · Phase 3 · [C8] DM reply: migration `htg_dm_replies` (pushed) adds `dm_messages.reply_to_id` + `reply_snapshot` and `send_dm(…, p_reply_to)`; long-press → Reply, reply strip above the composer, quoted original in the bubble. Long-press menus (groups + DMs) share a scrollable reaction bar (❤️ 🤑 📈 💯 🙌 🔥 👀 🙏 😂 👍 🚀 🎉 …) with haptics; holding a message ticks a haptic as the menu arms. 1 db:check check.
- 2026-11-27 · Phase 6 (first cut) · TLDR (D29): migration `htg_tldr_feed` (pushed) adds `app.tldr_days`, `app.ranked_mrr`, `app.public_author`, `tldr_feed`, `tldr_themes`, `my_bookmarks`, `tldr_search`, `tldr_usage`, `tldr_ask`. [R9] tab: TLDR header + search, All time / Week / Theme / Top Q / Top A / Saved chips, interleaved Top question (Peek pill), Top answer ("$X in replies", pink when eavesdropped, teaser + Peek above you) and yellow group insight cards, ask bar with Member quota / "Unlimited with Pro". [R9c] theme carousel (🔥 HOT) + list → filtered feed. [R9b] saved Q+A cards with un-save. [R10] `/tldr/ask`: chat with cited founders (tap → thread), "Ask my group this" (prefills the question queue) and Peek suggestions. 9 db:check leak checks. Follow-ups: nightly tagging/insights/embeddings and a written Ask answer once AI keys are set (§8.2, §8.4).
- 2026-11-27 · Dev · Dev mode (D28): migration `htg_dev_mode` (pushed) adds `dev_seed_batches`, `dev_set_my_plan`, `dev_reset_peeks`, `dev_clear_my_answer_today`, and flags jaryd3@built.studio admin. Edge function `dev-tools` (deployed) seeds batches (your band + up to 3 above + 2 in another category, N days of history with your answers on alternate days, threads, reactions, a question queue, DMs, TLDR insights + hot themes), wipes a batch or everything (including the old CLI seed), and fires triggers. Settings → Admin → Dev mode (DEV pill) → Seed test users with active batches. 3 db:check checks. Follow-up: wipe all seeded data before App Review.
- 2026-11-27 · Polish · Opening a thread no longer crashes: group and DM realtime channels get a unique name per mount (supabase-js reused `group:<id>` from the group screen underneath and threw “cannot add postgres_changes callbacks after subscribe()”). Group chat bubbles: others' bubbles start under the name instead of under the avatar; your own messages sit on the right with no avatar, name or MRR. Ladder rows show the full question, wrapping under the group name.
- 2026-11-27 · Polish · Group chat to the [R5]/[G5]/[G8] designs: `···` button in the yellow header opens group info, restyled as a 92% sheet (yellow combined MRR, stat tiles, members card, 2×2 Invite / Mute / Leave / Report). Long-press is now a focused overlay (dimmed room, reaction strip above the lifted message, plain action list below; Block stays for §11) instead of a bottom sheet. Dashed "Ask the group tomorrow · N in queue" card under today's divider and a "Vote on questions" link under the composer, both opening [R7]. Once you've answered, "Answered today above you" peek cards (from `my_ladder`) follow your answer. Send buttons use the pixel circle-arrow glyphs (outline idle, solid ready); TLDR title uses the wordmark font at 22; TLDR search uses the pixel search glyph; Chats rows get a visible 1px divider. Follow-ups: the menu's Share (own messages only) is a plain system share until the [C4] card lands; the peek cards have no answerer avatars (`my_ladder` doesn't return them).
- 2026-11-27 · Polish · Ladder rows (HTG Ladder + Other categories) get inset dividers. Long-press overlay and the group info / Ask form sheets now blur and darken the room behind them. TLDR ask bar is a real input (white circle-arrow send); sending opens [R10] with the question already asked. [R10] gets a history button: a Past chats sheet (your `tldr_conversations`, read under owner-only RLS) that reloads a chat to continue it, plus New chat.
- 2026-11-27 · Polish · [G1] locked room is a dark sheet with 28px rounded top corners on the yellow screen (square again once today unlocks). TLDR ask bar and the [R10] input are multiline and wrap long questions (Return still sends).
- 2026-11-27 · Phase 5 · [P1]/[P2] peek mode + group directory. Migrations `htg_peek_directory` + `htg_ultimate_peeked` (pushed): `start_peek()` (advisory lock, idempotent per group-day, Ultimate → weekly → credit with ledger −1, error codes), shared `app.peek_state` for ladder + group screen, `group_state.peeks_total` / `today.peeks` / `peek {state, plan, peeks_left, weekly_limit, credits}`, `group_days` + `peeks` / `power_cents` / `faces`, `my_ladder` rows + member `faces`, gated `group_search()`. 13 db:check checks. Client: groups above open a black [P1] screen (lock by the name, THEIR QUESTION TODAY, blurred room with an answers chip, big white Peek button with plan/peeks-left line, state CTAs, Get unlimited peeks › → paywall with Ultimate) and turn into [P2] (PEEKING chip, read-only room and menu, peeks on this question). Members: after answering, today's question moves from the header to a yellow card in the feed that opens a question page (all answers, replies/peeks/power tiles, tap an answer → thread); past readable day cards open it too; bulb removed from the composer; header chip is all-time peeks (D30); carousel cards show a lock and member faces. Group info: search icon (→ group search), latest 5 questions, All questions › directory with answers + answer power. Follow-ups: `set_eavesdrop` + the [P2] Eavesdrop button, `my_entitlements()`.
- 2026-11-27 · Phase 7 (early) · Invite gate (D31). Migration `htg_invite_gate` (pushed): `access_granted_at` (backfilled), `app.invite_inviter` (demo code or personal codes), `invite_code_status` returns the inviter card, `redeem_invite` grants access, `place_me` refuses `invite_required`. 7 db:check checks. App: Continue opens code entry → checking → inviter card + sign-in options, "I'm already a member" skips to sign-in; code-less sign-ups are turned away to the code step (also from the root gate if the app closed mid sign-up); "I don't have an invite code" sheet (Share to social, Text / WhatsApp Jaryd). Follow-ups: clear `invite_demo_code` when personal codes should work; create the official account so DEMOHTG credits it instead of the first admin.

- 2026-11-27 · Polish + D32 · Past questions tab. Migration `htg_past_questions` (pushed): `past_question_categories()` + `past_questions(category, sort, offset, limit)` on the TLDR scope; 4 db:check checks. App: third tab (bullet-list icon) with category chips, sort dropdown, rows with date · group (lock + Peek pill when locked) → question page or peek screen. Also: Ask sheet fits its content (no empty band under a short queue); the message menu's bookmark row uses the save glyph.
- 2026-11-27 · Polish + D33 · Crown. Migration `htg_group_crown` (pushed): `app.group_crown`, `crowned_users(ids, group?)`, `group_member_order(group)`; 4 db:check checks. App: pink crown glyph (`htg.crown`) by the name on chat/thread messages, members list (now ranked by real MRR) and profile.
- 2026-11-27 · Phase 5 + D34 · Eavesdrop + XP. Migration `htg_set_eavesdrop` (pushed): `set_eavesdrop(group, on, alerts)` (Ultimate only, upward only, stop always allowed); 4 db:check checks. App: [P2] bottom bar has a pink Eavesdrop on them button (outlined "Eavesdropping ✓" once on), header chip turns pink EAVESDROPPING, [P3] pink sheet (Start / Stop, or Get Ultimate → paywall). XP copy everywhere with /m; History tab title, green XP, gradient on readable rows. Follow-ups: eavesdropped groups in Chats with a pink badge, alerts, `in_tldr` wiring.
- 2026-11-27 · Polish · Ladder header reads `htg.ladder`; [P3] sheet slides over a faded dark gradient (as the design's 62% scrim) with a black top edge and round checks; the question page card is always yellow, older days too.
- 2026-11-27 · Polish + D35 · Thread/quote rules. Migration `htg_thread_quote_rules` (pushed): `post_message` refuses threads off non-answers and quotes of non-chat, and defaults thread replies into the group; 3 db:check checks. App: menu rules per kind, Also send to group on by default, thread replies in the room quote their answer (tap → jump + flash), "replied in thread ›" opens the thread (room and peek).
- 2026-11-27 · Phase 5 · Eavesdrop mode. Migration `htg_eavesdrop_mode` (pushed): `my_entitlements()`, `update_eavesdrop(group, alerts, in_tldr)`, `my_eavesdrops()` (Chats rows), `app.tldr_days` only counts eavesdrops with `in_tldr`, trigger `messages_eavesdrop_push` queues an `eavesdrop` push (collapsed per day, first 5 answers, respects block + plan + alerts); 5 db:check checks. App: pink EAVESDROPPING rows in Chats (today's question + answer count, or 'Ultimate ended'); [R11] switches Alert me when they answer / Add to my Summary and FULL HISTORY · SINCE; bottom bar Read-only · Ultimate; group info Stop eavesdropping. Follow-ups: plan matrix test (§15.2) on device.
- 2026-11-27 · Phase 6 + D36 · TLDR AI. Migration `htg_tldr_pipeline` (pushed): `app.tldr_tagged`, service-only `admin_tldr_untagged` / `save_tags` / `unembedded` / `save_embeddings` / `insight_inputs` / `save_insights` (cited ids must be that group's answers this week) / `hot`; user `tldr_ask_prepare` (24 readable sources by embedding + full text, visible insights, last 3 turns, quota) and `tldr_ask_finish` (citations rebuilt from readable ids, suggestions server-side). 14 db:check checks incl. embedding can't reach a group below. Web: `/api/cron/tldr-nightly` (01:00 UTC) and `/api/cron/tldr-week` (every 3h) in `vercel.json`, `web/lib/tldrPipeline.ts`, streaming `/api/tldr/ask` (NDJSON, [n] citations mapped to ids). App: Ask streams text as it's written via `expo/fetch` when `EXPO_PUBLIC_WEB_URL` is set, else SQL-only. Needs Jaryd: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` on Vercel, web deploy, `EXPO_PUBLIC_WEB_URL` in EAS env.
- 2026-11-27 · Phase 7 + D37 · Share + invites. Migrations `htg_invites_shares` + `htg_share_preview` (pushed): `app.grant_invite_credits` via triggers on primary membership + plan change (once per invitee, ledger +3, `invite_joined` push to the inviter), `my_invites()` (code, or DEMOHTG while D31's gate is on; joined/invited people, credits earned/left), `create_answer_share` (own live answer only, reused per identity choice), public `answer_share` (band label, never MRR; name/product only if chosen; disappears if deleted/hidden/banned), `answer_share_preview`. 12 db:check checks. Web: `/a/[id]` page + `/a/[id]/image` card (square / story), `/i/[code]` rebranded and fixed for the inviter object. App: [C4] `ShareAnswerSheet` (preview card, identity toggle, X / LinkedIn / Story / Copy link) from 'Share as card' on your own answers; [C5] `/invite` screen (code card, Share link / Copy, joined / peeks earned / peeks left, people list) from group info and Settings; `app/invite/[code]` so universal invite links prefill the code step (was a 404). Not backfilled: redemptions before today (would push the official account). Contacts list skipped (plan: optional, default off).
- 2026-11-27 · Phase 7 · Group splits. Migration `htg_group_splits` (pushed): `app.split_groups()` proposes for band-wide groups with ≥ `split_min_members` primary members (categories with ≥ `category_min_members` get their own group; skipped when none qualify; one open proposal per group; applies itself only if `auto_apply_splits`), `app.apply_split` (new category groups with `parent_group_id`, parent timezone and a copy of today's question; members move with `left_reason='split'`; their answer today carries over as text so the new room is open; parent becomes the band's Mixed group; `group_split` push), `admin_apply_split`, `admin_run_splits` (admin or service role). 8 db:check checks; relaxed the flaky 'Ask suggests peeking' check (ties between groups above). Web: Apply split / Check for splits now on `/admin/groups`, daily `/api/cron/group-splits`. App: group info links 'Earlier, before the split ›' to the parent's question directory (readable days via `was_moved_from`). Cohorts were already handled by `app.pick_group` on overflow. Not carried over: today's media on a moved answer (storage paths are unique).
- 2026-11-27 · Phase 7 · Monthly revenue re-check. Migration `htg_revenue_recheck` (pushed): `app.move_band` (primary and same-kind category/mixed memberships move to the new band, left with `band_move` so old days stay readable; a primary left on purpose stays left), `admin_due_rechecks` / `admin_recheck_revenue` (service only: up moves now with a `band_up` push; down sets `below_band_since` and moves on the next check ≥ `band_down_min_days`=20 later; a dead key (invalid, permission removed, no MRR) starts `disconnect_grace_days`; provider outages are retried next run), `my_band_change` / `ack_band_change`. `admin_record_revenue` now also moves the group when a reconnect lands in a different band. New settings `revenue_recheck_days`=30. Edge: provider code moved to `_shared/revenue.ts`; new `revenue-recheck` (auth = the caller's key must run the service-only RPCs), both deployed; web cron `/api/cron/revenue-recheck` daily 06:00 UTC. App: `/band-change` (celebration up, plain note down) opened from Chats or the push; Chats banner counts down the grace window, then 'Your groups are paused' (pausing itself was already `user_band` → `can_post`/`can_read_day`). 16 db:check checks; verified screen + banner in the simulator. Follow-up: no reminder push before grace ends.
- 2026-11-27 · Phase 7 · Lapsed + send states. Migrations `htg_lapsed_dms` (pushed): `app.can_dm` needs a plan unless one side is official; a `dm_messages` insert trigger rejects plan `none` senders outside the Jaryd thread (`plan_required`), so lapsed founders keep only the Jaryd DM while paying members can still write to them. `htg_open_jaryd_dm` (pushed): `open_jaryd_dm()` ensures and returns the thread. Paywall (hard mode) now has 'Message Jaryd' and a Settings gear (delete account, legal; plan §11), and says 'Your subscription ended' when `plan_expires_at` has passed. Composer: a failed send keeps the text and photos, says 'Not sent. Check your connection.' for network errors, and offers Retry (no NetInfo: would need a native build). The empty-group 'Be the first to answer' state was already in the room. 6 db:check checks. Note: there is no official account on the remote yet (nobody has signed up as `hermannjaryd@gmail.com`), so no one has a Jaryd thread until Jaryd signs up; the trigger then backfills everyone.
- 2026-11-27 · Phase 8 · Review account. `seed-dev.mjs --review` (`npm run seed:review`, `seed:review:clean`): creates/refreshes `review@htg.chat` (fixture revenue $7.2k, no stored key, no plan by default so the paywall shows; `--plan pro` for your own testing), then seeds the cast around it with `@review.htg.test` dummies and `.seed-review.json`. Clean is scoped: stray past days only in the dummies' groups, and review mode only sweeps its own manifest groups. Dummies now get `access_granted_at` (invite gate D31). Ran on the remote: reviewer placed at $5–10k with 13 founders (6 in its group). Draft App Review notes in §11.4.
- 2026-11-27 · Phase 8 · Legal + funnel + deletion copies. `web/public/terms.html` and `privacy.html` rewritten for htg.chat (revenue keys and monthly re-check, who sees what incl. peeks/crown/share cards, Anthropic + OpenAI processing and consent, on-device dictation, deletion, 18+ per D38, UGC zero-tolerance + 24h reports, plans and lapsed state); `/terms` and `/privacy` rewrites in `vercel.json`. Permission strings already matched §11.5. PostHog funnel events: `onboarding_step_viewed`, `revenue_verified` / `revenue_verify_failed` (provider, band, error code; no amounts), `paywall_viewed`, `plan_purchased` / `purchase_cancelled` / `purchase_failed`, `answer_posted` / `message_sent` (mode, voice, media count), `peek_started`, `eavesdrop_started` / `_stopped`, `tldr_asked`, `invite_shared`, `invite_redeemed`. Migration `htg_scrub_copies` (pushed): account deletion now also removes copies in other people's bookmarks, DM quote/reply snapshots, TLDR top answers, Ask citation excerpts and share cards (3 db:check checks). Legal text is a draft for Jaryd's review. Still open in that §14 line: App Privacy labels and App Store metadata/screenshots (App Store Connect).

- 2026-11-29 · Launch infra · htg.chat on Vercel (D39). New project `htg-chat` (prod branch `v2-htg-chat`, root `web`), env: Supabase URL/anon, PostHog, `NEXT_PUBLIC_SITE_URL`, service role key and a new `CRON_SECRET` (production). Domains `htg.chat` + `www.htg.chat` (308 to apex) attached; waiting on GoDaddy DNS. Supabase auth allow-list now includes `https://htg.chat/admin/auth/callback` and the `www` variant. First production deploy READY; verified `/admin` signed in as an admin (Home, Groups, Users, Reports), `/terms`, `/privacy`, AASA, cron 401 without the secret; all six crons registered. Still needed: `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` on `htg-chat` (question agent, TLDR, Ask).
- 2026-11-29 · Phase 7 · Personal invite codes (D40). Audit: all 35 remote accounts already had a unique code (sign-up trigger, PK + one per user, collision retry, unambiguous alphabet), but D31's demo mode made `my_invites` show DEMOHTG to everyone and rejected personal codes. Migration `htg_personal_invite_codes` (pushed): check constraint tightened to the I/O/0/1-free alphabet, defensive backfill, `app.normalize_invite_code`, `app.invite_inviter` accepts DEMOHTG or the personal code of a member with access, `my_invites` returns your own code (drops `demo`). 7 new db:check checks, 1 updated. App: `+` next to your avatar in the Chats header opens `InviteSheet` (founder-invite-only copy, big tap-to-copy code, "+3 peeks per founder who joins" once they're placed + subscribed, joined / peeks left, Share invite / Copy link / Copy code, link to `/invite`); `invite_shared` now carries `method` (share / copy_link / copy_code); the demo note is gone from `/invite`. Follow-ups: the splash inviter card says "You and X will get 3 free peeks" but only the inviter is credited; decide whether invitees get peeks or change the copy. (Resolved by D41.)
- 2026-11-29 · Phase 7 · Invite eligibility + two-sided credits (D41). Migration `htg_invite_eligibility` (pushed): `app.invite_blocker`, `app.invite_inviter` refuses personal codes of unplaced or non-paying owners (DEMOHTG unaffected), `app.grant_invite_credits` also credits the invitee, one-off backfill for already-converted invites (none on the remote), `my_invites` returns `blocker` and no code while blocked. On the remote 33 of 35 accounts can invite; the other two are the unplaced "Jaryd" account and the unpaid review account, which now sees the locked state. 5 db:check checks. App: locked state in the `+` sheet and `/invite` (reason + See plans), reward copy "You both get +3 peeks when a founder joins with your code", splash card "You and X will each get 3 free peeks when you join".- 2026-11-30 · Launch infra / Phase 7 · `htg.chat` DNS live (apex + www → apex), `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` on `htg-chat` (OpenAI account has no credits yet, so embeddings fail until billing is added). Splash code sheet: terms line removed from the code step (kept on the sign-in step; terms are accepted in onboarding `how`), new "I don't have a code" link opens the no-code sheet. No-code sheet: "Ask for one on social", Email Jaryd (mailto hermannjaryd@gmail.com). Founder invite sheet restyled to the splash sheets' light scheme: yellow code box, black Share invite.
- 2026-11-30 · Launch infra · htg.chat as the domain (D42). Supabase Site URL → https://htg.chat; EAS `EXPO_PUBLIC_WEB_URL` set (production/preview/development); app legal + share/invite links, universal links (htg.chat + hey100.com), `+native-intent` hosts; web AASA reduced to `/i/*`, site/App Store defaults, htg branding on the invite/share/404 pages and metadata (homepage unchanged); hey100.com + www moved to `htg-chat` with a 308 redirect to htg.chat (app-link file excluded). Old `hey100` project keeps `hey100.vercel.app` only, no crons. App-side changes ship with the next build. Follow-ups for Jaryd: App Store Connect URLs, branded auth email (custom SMTP).
- 2026-11-30 · Launch infra · htg.chat homepage from Claude Design (`~/Desktop/htg.chat Home.html`) replaces `web/public/landing.html`. The 15 MB embedded video is the same file as `web/public/pitch.mp4`, so the bundle points there (page 1.5 MB). Icons point at the htg icons. Invite requests post to `/api/waitlist` (same Neon waitlist table as Hey100); `DATABASE_URL`/`POSTGRES_URL` copied to `htg-chat`. Signup notifications and the welcome email stay off until `NOTIFY_RESEND_KEY`/`NOTIFY_TO` and `WAITLIST_WELCOME_SECRET` are added (secrets can't be copied).
- 2026-12-01 · Launch infra · Homepage apply flow. Hero copy ("Join the group chat…" + two icon rows), note + Follow the build side by side, floating CTA is "Apply for access" only, between-slide overlays (match / build) removed so slides animate their own content. Join is email-first ("Apply for an invite"), then a 4-step modal in the onboarding colours (product link → revenue band → iOS/Android → optional social, email shown above "Apply to join htg.chat") → Instagram follow screen. Each step saves to the Neon `waitlist` row (`web/db/waitlist-apply.sql`, applied: `revenue_band`, `phone`, `social`, `source`, `applied_at`); later steps need the row's code from the email step; the notify email (all fields) sends on completion. Template now lives in `web/landing/template.html`; `node web/landing/build.mjs` writes it into `landing.html`. Follow-ups: `NOTIFY_RESEND_KEY` / `NOTIFY_TO` still missing on htg-chat, so the application email doesn't send yet.
- 2026-12-01 · Launch infra · Homepage polish. Hero: second half of the headline yellow, smaller icon rows; image-panel mark is the new htg-black icon (`/icons/htg-mark.png`); hero side screens are now the app's History (left) and TLDR (right) instead of two group previews. Slides 2 and 3 use the app's Composer bar (+, input with mic glyph, send arrow; bulb in chat). Apply modal social step: LinkedIn / Instagram / X dropdown + handle or link; a pasted link is kept and its host sets the platform, a handle becomes the profile URL (client preview + same rule on the server); new `waitlist.social_platform` column (applied).
- 2026-12-01 · Launch infra · Homepage demo. Smaller wordmark, Jaryd note + Follow the build chips removed, first icon row unbolded, hero question/answer stickers removed. The hero phone is now an interactive demo built from `scripts/seed-dev.mjs`: tab bar switches Chats / History / TLDR; Chats opens the $5–10k group (today's answers, Maya's thread), Jaryd's welcome DM, Tom's DM and ladder peeks ($50k+ shows the Ultimate lock); History rows open past days or peeks; TLDR cards open the group or a peek. Hidden screens and stickers no longer catch clicks. "Try me" pill under the phone at step 0.
- 2026-12-01 · Phase 4 · History [PQ] defaults to "Highest XP" sort (app; ships with the next build). Homepage History matches: rows sorted by XP with the XP shown, bigger answer/reply counts across the demo; hero copy "at your revenue-level".
- 2026-12-01 · Launch infra · Homepage: hero side screens removed; logo swaps (top-left smiley, bottom-left Quicker.chat). Mobile is hero + a near-full-screen interactive phone only (no floating logos, steps/note sections hidden, step pinned to the hero); footer kept.
- 2026-12-01 · Launch infra · `/admin/signups`: waitlist (Neon) list with totals, All / Applied / Didn't finish filters, search, and how far each person got in the apply modal. Admin-only (adminSession check in the page). Follow-up: signup emails on htg-chat still need `NOTIFY_RESEND_KEY` / `NOTIFY_TO`.
- 2026-12-02 · Homepage · Floating community logo at bottom-right (82%/76%, face-6) swapped from the 'S' icon (`logo-6.png`) to Athyna (`web/public/landing/logo-athyna.png`); founder avatar and position unchanged.
- 2026-12-02 · Launch infra · Waitlist welcome email now sends from the web app via Resend (`welcomeSignup` in `web/lib/waitlist.ts`, sharing the generalised `sendNotify`), since OneSignal disabled email for the app. The Supabase `waitlist-welcome` function stays deployed but is unused by web; `WAITLIST_WELCOME_SECRET` is now unused by web code. Follow-ups: on htg-chat set `NOTIFY_RESEND_KEY` / `NOTIFY_TO`, verify htg.chat as a Resend sending domain and set `NOTIFY_FROM` (e.g. `htg.chat <jaryd@htg.chat>`). Until then the sandbox sender only delivers to the Resend account owner, so applicants get nothing.
- 2026-12-02 · Launch infra · `NOTIFY_RESEND_KEY` (sensitive) and `NOTIFY_TO` (hermannjaryd@gmail.com) set on htg-chat production; production redeployed (Ready, aliased to htg.chat). Direct Resend test and a live `/api/waitlist` email-step sign-up both delivered to hermannjaryd@gmail.com from the sandbox sender. `htg.chat` added as a Resend domain (status `not_started`), so `NOTIFY_FROM` is still unset. Follow-ups for Jaryd: add the Resend DKIM/SPF records in GoDaddy (DKIM TXT `resend._domainkey`, MX + TXT on `send`, CNAME `rsend`), verify in Resend, then set `NOTIFY_FROM` = `htg.chat <jaryd@htg.chat>` and redeploy; delete the test row `hermannjaryd+alerttest@gmail.com` (sign-up #62) from the Neon `waitlist` table (Vercel won't release the secret `DATABASE_URL`).
- 2026-12-02 · Homepage · Apply modal, product-link step only: added a white chat bubble from Jaryd (round avatar, bold 'Jaryd' label, 2px #111 border + sticker shadow) above 'Link to your product' saying 'Almost there, to help us review your application please answer these quick questions'. Verified at desktop and 390px mobile with `/api/waitlist` stubbed (no waitlist rows created). Other steps unchanged.
- 2026-12-02 · Homepage · Hero row copy: added a comma after 'revenue-level' in the answer-to-unlock row, and extended the peek row to '…talking about. Eavesdrop on the biggest' (no trailing period, matching the other rows). Rebuilt `web/public/landing.html`.
- 2026-12-02 · Homepage · Hero, desktop only: added a Jaryd chat bubble below the invite line (same look as the apply-modal bubble: avatar, bold 'Jaryd' label, white card, 2px #111 border, tight bottom-left corner, max-width 460px) saying 'Made by Jaryd. Product leader with 10 years XP, ex-founder (acquired), and creator of The-Diff newsletter read by 50,000 founders', with 'The-Diff' linking to https://the-diff.com in a new tab. Hidden on mobile via `deskFlex`. Verified at 1280, 1440, 1920 and 390. Follow-up: on the dark hero the #111 border and sticker shadow barely show; switch to a lighter border/shadow if it should pop more.
- 2026-12-02 · Launch infra · Waitlist 'started' alert delayed: the email step no longer emails Jaryd immediately; it schedules the alert with `waitUntil` (`@vercel/functions`), sleeps `STARTED_ALERT_DELAY_MS` (3 min), re-reads `applied_at` and only sends 'htg.chat sign-up #N' if the application is still unfinished (body now says it's been 3 minutes). Someone who completes within 3 minutes produces only the full application email. Route `maxDuration = 300`; Resend idempotency key `waitlist-start/<id>` unchanged. Verified on production: an email-only sign-up got its 'sign-up' alert 3:01 later; a sign-up that completed within seconds produced only the application email. Test rows deleted from Neon.
- 2026-12-02 · Homepage · Hero Jaryd bubble restyled: label now 'Jaryd' (bold) + ', building htg.chat' (muted), copy starts 'Hey, I'm a product leader with 10 years XP…' (The-Diff link kept), and the card is a 2px white outline on charcoal `#2E2E2D` (the site's charcoal surface token) with white text (body 85%), no sticker shadow; avatar ring now white too. Apply-modal bubble untouched. Verified at 1280 and 1440.
- 2026-12-02 · Homepage · Hero Jaryd bubble now collapses to one line: body truncates with '…' by default (`jarydOpen` state, default false) and clicking the bubble (or Enter/Space; `role=button`, `aria-expanded`) toggles the full message. The-Diff link is only clickable/focusable when expanded and stops propagation so it doesn't collapse the bubble. Label row always visible; apply-modal bubble untouched. Verified collapsed/expanded at 1440.
- 2026-12-02 · Homepage · Hero email form is now active by default on desktop: the email input (the only email field; the apply modal starts at the product-link step) gets `autoFocus` plus a `focus({preventScroll:true})` after mount, only when the viewport is ≥960px, the pointer isn't coarse, and nothing else already has focus. Mobile/touch never auto-focuses (no keyboard pop). New `.email-pill:focus-within` rule gives the pill a #00FF00 border + 3px lime ring; the red error border still wins while an error shows. Verified at 1440 (focused on load) and 390 (unfocused on load, lime ring on tap).
- 2026-12-03 · Polish · Four fixes. (1) Chats: the green check, "founder, htg.chat" and pinning keyed on `my_threads().is_official`, which is a thread flag (either side official), so on the official account every DM showed the badge on the other person; now keyed on `other.is_official` (Settings' Jaryd row too). (2) Onboarding revenue 'Is this safe?' / 'Why revenue?' sheets use `Sheet light` with ink text (no other onboarding step uses a Sheet). (3) Migration `htg_welcome_dm_copy` (pushed): `app.settings.welcome_messages` is Jaryd's new three messages (intro, direct line + bio, two tips: answer first to unlock / share your code for +3 peeks each), one second apart; only new threads get it. db:check asserts 3 messages in order. (4) `src/lib/openLink.ts`: http(s) opens in the in-app Safari view (page sheet, dark toolbar, yellow controls), other schemes go to `Linking`; used for profile product link + socials, `LinkedText`, key-step guides. Share intents (X/LinkedIn), mailto/sms, subscriptions and legal (`/browser` WebView) unchanged. No native build needed (expo-web-browser already in the binary). Follow-up: Jaryd to edit the tips copy if wanted.
- 2026-12-03 · Phase 7 · Sign-in sheet code step: "I'm already a member" is now an outlined secondary `PillButton` (white fill, 2px #111 stroke) labelled "Login, I'm already a member", directly under "Access htg.chat"; "I don't have a code" stays a muted link. Inviter card link and the `NEEDS_CODE` notice on the splash use the new label; `PillButton` sets `accessibilityLabel` from its label. Typecheck only, not run on a simulator.
- 2026-12-03 · Push · Checked push end to end for hermannjaryd@gmail.com: crons `htg-question-drops` / `htg-drain-push` run, his OneSignal user has one subscribed iOS subscription (SDK 5.5.0, app 0.1.3, production APNs), and today's question drop went out at 08:00 ET. Fixed parallel drains double-sending: every outbox insert wakes `send-push`, so the 08:00 burst started dozens of drains that all read the same pending rows; migration `htg_push_claim` claims rows as `sending` under `skip locked` (retried after 5 min). `send-push` now records `onesignal:<id>` on sent rows, keeps OneSignal's error text on `onesignal_no_audience` failures, and takes service-role `{inspect: userId}` (subscriptions, no tokens) and `{notification: id}` (delivery counts) for debugging. Test push through the outbox: APNs accepted (ios successful 1). Most other drop failures are accounts with no subscribed device ("All included players are not subscribed"). Follow-ups: no record of why he got no drop on 12-02 (no outbox row, so he was excluded at enqueue; likely a lapsed TestFlight plan or a dev-mode answer later cleared); `received` stays 0 until the NSE is enabled.
- 2026-12-03 · Phase 7 · Sign-in sheet code step: the dark "Access htg.chat" `PillButton` now leads with the pixel open-padlock glyph (`glyphs.unlock`, existing `assets/images/glyphs/unlock.png`, transparent), 19px, tinted white; disabled state keeps the button's 0.5 opacity. Typecheck only, not run on a simulator.
- 2026-12-03 · Phase 3 · Attachments + polls (D44, D45). Backend (a0d4d34, pushed): migrations `htg_attachments` (media `kind`/name/size/duration/poster/url columns, 1 GiB buckets with doc/video MIME types, GIPHY URL allowlist, poster-aware storage policy, `attach_dm_media`, deletes and account scrub return poster paths) and `htg_polls` (tables, RLS, `create_poll`/`vote_poll`/`add_poll_option`/`close_poll`/`poll_results`, polls can't be edited, realtime); db:check +43 checks; remote smoke test with throwaway users (TUS upload, signed-URL gating for locked and outside users, GIPHY, hidden voters, realtime only to unlocked members, poll report) then deleted. Client: `AttachDrawer`, `GifPicker`, `MediaView` (grid, inline `expo-video`, file cards via `openLink` + share), `PollComposer`, `PollCard` (optimistic votes, voter faces, add option, end poll), composer progress bar + Cancel, DM media + labels. New native modules `expo-media-library`, `expo-document-picker`, `expo-video-thumbnails` are lazy-loaded so older binaries don't crash (no Recent grid / posters / Files there). Follow-ups: new native build; Jaryd to raise Storage global upload limit 500 MiB → 1 GB and add `EXPO_PUBLIC_GIPHY_KEY` to EAS env; DM push for an attachment-only message still says "Sent a photo"; not run on a device or simulator.
- 2026-12-03 · Push · Group notifications (D46): migration `htg_group_notify` (pushed) adds `memberships.notify_mode` / `last_digest_at`, `group_notify` / `set_group_notify`, streaming fan-out in `app.on_message_push` + `polls_push` (body per recipient via `can_read_day`), `app.push_group_digests` (cron `htg-group-digests`), question drops for every group, `invite_redemptions_push`, and the 3-minute welcome DM (`app.pending_welcomes`, `app.deliver_welcome`, cron `htg-welcome-dms`; `open_jaryd_dm` delivers early). `send-push` (deployed) maps the group events to the `groups` pref and drops them in quiet hours. [G8] Notifications cards (Streaming / Digest, Recommended by size) above Combined group XP; mute toast fixed to match §9. Checked on the remote in rolled-back transactions: welcome thread hidden then 3 messages + 1 push; locked members get no content, unlocked get the text. Follow-ups: a Settings toggle for the `groups` pref; DMs already stream (unchanged).
- 2026-12-03 · Phase 4 · Question carry-over (D47): migrations `htg_question_carry_over` + `htg_queue_carried` (pushed) add `question_candidates.carry_over` / `carried_from`, `app.carry_over_question` (called by `ensure_today_question` before the queue expires), carried rows excluded from `admin_agent_groups` and the one-ask-per-member index, `question_queue` returns `carried`. Backfilled all 10 active groups (each now has one carried AI runner-up for tomorrow). [R7] byline adds "· from yesterday".
- 2026-12-03 · Phase 7 · Bounties (D48), behind PostHog flag `bounties` (admins only) + `bounties_enabled` kill switch. Backend (29799a5): migrations `htg_bounties` + `htg_bounty_settings` (pushed) add bounties / accepts / claims / payouts, `app.payout_accounts`, `app.subscription_events`, the `app.bounty_sync` claim engine on answer / plan / ban / revenue / category / subscription triggers, `bounty_daily` cron, app RPCs (`bounties_board`, `accept_bounty`, `my_bounties`, `my_earnings`, `invite_code_status.may_earn`) and admin/service RPCs; RevenueCat webhook records RENEWAL / REFUND / EXPIRATION / CANCELLATION; `bounty` push → `bounties` pref; `src/lib/flags.ts` `useFlag` + `is_admin`/`plan` person properties. Full lifecycle checked on the remote in a rolled-back transaction (reserved $135 at Ultimate 1.5× → qualified → payable after renewal). Web (cd1f042): `/admin/bounties`, `/earnings` (magic-link sign-in, Stripe Connect Express onboarding), Connect `account.updated` webhook, Monday payout cron (off unless `BOUNTY_PAYOUTS_ENABLED`), hourly waitlist-overlap cron; draft Bounties section in Terms (`/terms#bounties`). App: [B0] Chats banner, [B1] board, [B2] detail + [B2a] accept sheet, [B3] My bounties trackers, [B4] read-only Earnings, [B5] invite-splash disclosure (always on). Follow-ups (Jaryd): Stripe Connect platform setup + `STRIPE_SECRET_KEY` / `STRIPE_CONNECT_WEBHOOK_SECRET` on htg-chat; Supabase redirect allow-list `https://htg.chat/earnings/auth/callback`; legal review of the Terms section, Apple notes, tax; not run on a device; "2 answers in 30 days" copy is hardcoded in the app.
- 2026-12-04 · Phase 7 · Bounties seeded live (from the design board, 30 days, ending 2027-01-03): $50k+ any $1,000 × 5, $25–50k any $470 × 10, $10–25k SaaS $220 × 10, $5–10k any $90 × 10. Monthly budget raised to $4,000 (migration `htg_bounty_budget`, pushed).
- 2026-12-04 · Phase 7 · Bounties: account-age rule for accepting dropped (migration `htg_bounty_no_age_rule`, pushed); paid plan still required via `invite_blocker`.
- 2026-12-04 · Phase 3 / 7 · Feedback batch. Chat media (7cc2e33): video sends were always rejected because iOS reports fractional-millisecond durations (`::integer` failed after upload); migration `htg_video_notes` rounds media numbers and adds a DM-only `video_note` kind (≤ 65 s); upload errors now name the cause; full-screen album viewer on tapping images; DM `+` → Video note round recorder + circular bubble. Report freeze (3fdef30): sheets opened while the menu's native modal was still dismissing left an invisible modal on iOS; `src/lib/afterDismiss.ts` now sequences every menu action (DM ··· menu, DM and group long-press). Invite sheet shows "Earn bounty by inviting founders" instead of +3 peeks when the `bounties` flag is on (UI only; credits still granted). History/TLDR (086dc05): migration `htg_peek_counts` adds unique-peeker counts to `past_questions` (eye + count next to $ XP, "Most peeks" sort) and `top_peeked` to `tldr_feed` (top 3 in scope with ≥ 2 peekers); Saved uses the chat bookmark glyph. Intro offers + full-price-renewal bounty rule (0ef944c, D50). Pending groups (D49): migration `htg_pending_groups`, `my_pending_group`, Chats pending row, onboarding/band-change copy, `group_open` push. db:check updated for D46's delayed welcome DMs (all green). Follow-ups: next native build for pending UI, video notes viewer Save to Photos permission; `my_groups` doesn't list pending groups; TLDR search has no `top_peeked`.
- 2026-12-04 · Phase 5 · DM gate (D51): migration `htg_dm_pro_gate` (pushed) makes `open_dm` require Pro/Ultimate + a shared group for new non-official threads; upgrade toast in the profile Message button and long-press "Message privately"; db:check covers Member → `dm_needs_pro` and the Jaryd DM. Video note tile in the DM `+` drawer uses the pixel camera glyph (`glyphs.videoCamera`).
- 2026-12-04 · Dev · Mock pending group (D28/D49): migration `htg_dev_mock_pending` (pushed) adds `groups.dev_mock`, excludes it from `find_target` and `open_ready_groups`, and adds admin-only `dev_mock_pending_group(on)` (a pending group in your own band/slot with you waiting, never replaces a real wait). Dev mode → Test data → Mock pending group toggles it; Chats shows the locked "(pending)" row. `dev-tools` wipe no longer deletes real pending groups (they have no memberships); it does remove the mock. 4 db:check checks.
- 2026-12-04 · Phase 3 · Pending group sheet (D52): migration `htg_pending_waiting` (pushed) adds `waiting` + `holding` to `app.pending_for`; `PendingGroupSheet` replaces the toast in Chats; row icon is the yellow unlock glyph. 1 db:check check.
- 2026-12-05 · Phase 7 · Peek Pool (D53), behind PostHog `peek_pool` (admins only, created) and `peek_pool_enabled` (off; admins bypass). Backend (c7bfbdc, pushed): migration `htg_peek_pool` with eligibility periods + Jaryd welcome DM card, past-day peeks (`start_peek(p_date)`), eavesdrop 2× weight, pool math with re-split to eligible members, monthly close on the 1st (pg_cron), earnings in `my_earnings` + `admin_bounty_payouts_due`, weekly recaps + push, admin RPCs, `dev_peek_pool`; db:check covers it. Webhook (851eab6, deployed) records price + store net for purchases/renewals. App: Earn tab replaces Bounties (Bounties / Peek Pool / Payouts), first-tap explainer, Peek Pool page with checklist and "could have earnt", Your share, Peek history, Payouts filter; group pool chip + banner + per-answer earnings on your own messages; weekly recap card + recap screen with upgrade CTA; Jaryd DM link card; day screen "Peek this question" for Pro on past days, Ultimate past-day reads recorded, History opens locked past days; paywall Pro/Ultimate "Eligible for Peek Pool earnings"; Dev mode → Peek Pool chips. Web: payout cron sends pool earnings with bounty claims (`p_earnings`), `/admin/peek-pool` (settings, boosts, month view, close, payouts due), earnings page labels pool rows, terms `#peek-pool`. Follow-ups: QA with Dev mode chips on a native build, then turn on `peek_pool_enabled` and raise the flag; Android/Google Play net revenue untested.
