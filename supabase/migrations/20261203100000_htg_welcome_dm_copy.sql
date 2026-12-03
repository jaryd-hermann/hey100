-- htg.chat: new welcome DM copy from Jaryd, three messages in order.
-- app.ensure_official_thread inserts them one second apart at sign-up, so the
-- order is stable. Only threads created from now on get it: existing Jaryd
-- threads already have their messages and are never re-sent.

-- ============ EDIT THE WELCOME MESSAGES HERE ============
-- One JSON string per DM message, sent top to bottom. Escape " as \".
-- To change them later, copy this file to a new migration with a later
-- timestamp and edit the strings (or update app.settings directly).
insert into app.settings (key, value) values
  ('welcome_messages', $json$[
    "Yoo! I'm Jaryd, founder of htg.chat -- welcome welcome! 🪩",
    "This is a direct line of coms with me, you can message me about anything...questions, bugs, app ideas, etc. I'm a product leader with 10 years XP, built my first company to $2m in sales and sold it, and write about product and growth to 50k founders every week. Happy to help!",
    "Two tips as you get started: 1) Answer today's question first, it unlocks everyone's answers, and the earlier you answer the more replies you get. 2) Share your invite code (tap + next to your avatar in Chats). When a founder joins with it, you both get +3 peeks into the groups above you."
  ]$json$)
on conflict (key) do update set value = excluded.value;
-- ========================================================
