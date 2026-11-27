import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { askClaude, embed, EMBED_MODEL, extractJson, MODEL } from './ai';

/** Plan §8.2. Every read and write goes through admin_tldr_* RPCs (service role). */

const THEMES = [
  'pricing',
  'hiring',
  'channels',
  'retention',
  'fundraising',
  'tooling',
  'product',
  'ops',
  'burnout',
] as const;

type Untagged = { id: string; kind: string; question: string; body: string };
type InsightInputs = {
  groups: {
    group_id: string;
    label: string;
    theme: string;
    messages: { id: string; body: string }[];
  }[];
  themes: {
    theme: string;
    label: string;
    answers: number;
    groups: number;
    subtopics: string[] | null;
  }[];
};

export type StepResult = { step: string; done: number; error?: string };

async function logRun(
  db: SupabaseClient,
  kind: 'tldr_tag' | 'tldr_summary',
  status: 'ok' | 'error',
  meta: Record<string, unknown>,
  error?: string,
) {
  await db.rpc('admin_log_ai_run', {
    p_kind: kind,
    p_group: null,
    p_model: MODEL,
    p_input_tokens: null,
    p_output_tokens: null,
    p_status: status,
    p_error: error?.slice(0, 500) ?? null,
    p_meta: meta,
  });
}

const TAG_SYSTEM = `You tag founder answers for a digest. Each item is an answer (or a thread reply) to a daily question in a private founders' group chat.

For each item pick 1 to 3 themes from exactly this list: ${THEMES.join(', ')}.
Add a short lowercase subtopic (2-4 words, e.g. "annual plans", "first hire") and a confidence from 0 to 1.
If an item has no real content, return an empty themes list for it.

Reply with JSON only: {"items":[{"n":1,"themes":[{"theme":"pricing","subtopic":"annual plans","confidence":0.9}]}]}`;

const TagOutput = z.object({
  items: z.array(
    z.object({
      n: z.number().int(),
      themes: z
        .array(
          z.object({
            theme: z.string(),
            subtopic: z.string().optional().default(''),
            confidence: z.number().optional().default(0.5),
          }),
        )
        .max(3),
    }),
  ),
});

/** Tags up to `batches` × 50 new answers and replies. */
export async function tagNew(db: SupabaseClient, batches = 8): Promise<StepResult> {
  if (!process.env.ANTHROPIC_API_KEY)
    return { step: 'tag', done: 0, error: 'anthropic_unconfigured' };
  let done = 0;
  for (let b = 0; b < batches; b += 1) {
    const { data, error } = await db.rpc('admin_tldr_untagged', { p_limit: 50 });
    if (error) return { step: 'tag', done, error: error.message };
    const items = (data ?? []) as Untagged[];
    if (!items.length) break;

    const prompt = items
      .map(
        (m, i) =>
          `#${i + 1} (${m.kind === 'answer' ? 'answer' : 'reply'}) Q: ${m.question}\nA: ${m.body}`,
      )
      .join('\n\n');
    try {
      const parsed = TagOutput.parse(
        extractJson(
          await askClaude(TAG_SYSTEM, [{ role: 'user', content: prompt }], { maxTokens: 4000 }),
        ),
      );
      const byN = new Map(parsed.items.map((it) => [it.n, it.themes]));
      const rows = items.map((m, i) => ({
        message_id: m.id,
        themes: (byN.get(i + 1) ?? []).filter((t) =>
          (THEMES as readonly string[]).includes(t.theme),
        ),
      }));
      const { error: saveError } = await db.rpc('admin_tldr_save_tags', { p_rows: rows });
      if (saveError) throw new Error(saveError.message);
      done += items.length;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await logRun(db, 'tldr_tag', 'error', { batch: b, size: items.length }, message);
      return { step: 'tag', done, error: message };
    }
  }
  if (done) await logRun(db, 'tldr_tag', 'ok', { tagged: done });
  return { step: 'tag', done };
}

/** Embeds up to `batches` × 100 answers and replies that have no vector yet. */
export async function embedNew(db: SupabaseClient, batches = 5): Promise<StepResult> {
  if (!process.env.OPENAI_API_KEY) return { step: 'embed', done: 0, error: 'openai_unconfigured' };
  let done = 0;
  for (let b = 0; b < batches; b += 1) {
    const { data, error } = await db.rpc('admin_tldr_unembedded', { p_limit: 100 });
    if (error) return { step: 'embed', done, error: error.message };
    const items = (data ?? []) as { id: string; text: string }[];
    if (!items.length) break;
    const vectors = await embed(items.map((m) => m.text));
    if (!vectors) return { step: 'embed', done, error: 'embed_failed' };
    const { error: saveError } = await db.rpc('admin_tldr_save_embeddings', {
      p_model: EMBED_MODEL,
      p_rows: items.map((m, i) => ({ message_id: m.id, embedding: vectors[i] })),
    });
    if (saveError) return { step: 'embed', done, error: saveError.message };
    done += items.length;
  }
  return { step: 'embed', done };
}

const GROUP_SYSTEM = `You write one insight for a founders' group digest. You get this week's answers from one group on one theme, each with an id.

Write 1 or 2 plain sentences (under 220 characters total) on what the group converged on or disagreed about. Concrete over generic. No names, no exact revenue figures, no hype.
Cite the ids of the 2-5 answers that support it.

Reply with JSON only: {"text":"...","message_ids":["<id>", "..."]}`;

const THEME_SYSTEM = `You write one line for a founders' digest about a theme across many groups. You only get counts and the subtopics people discussed, never their words.

Write 1 sentence (under 160 characters) on what founders are talking about in this theme this week, from the subtopics. No names, no numbers except the group count if useful.

Reply with JSON only: {"text":"..."}`;

const GroupInsight = z.object({
  text: z.string().min(10).max(400),
  message_ids: z.array(z.string()).max(8),
});
const ThemeInsight = z.object({ text: z.string().min(10).max(400) });

/** Writes this week's group insights (≥3 answers per group × theme) and theme lines (D36). */
export async function summarise(db: SupabaseClient, maxCalls = 40): Promise<StepResult> {
  if (!process.env.ANTHROPIC_API_KEY)
    return { step: 'summarise', done: 0, error: 'anthropic_unconfigured' };
  const { data, error } = await db.rpc('admin_tldr_insight_inputs');
  if (error) return { step: 'summarise', done: 0, error: error.message };
  const inputs = data as InsightInputs;

  const rows: Record<string, unknown>[] = [];
  const failures: string[] = [];
  let calls = 0;
  for (const g of inputs.groups) {
    if (calls++ >= maxCalls) break;
    const prompt = `Group: ${g.label}\nTheme: ${g.theme}\n\n${g.messages.map((m) => `[${m.id}] ${m.body}`).join('\n\n')}`;
    try {
      const out = GroupInsight.parse(
        extractJson(
          await askClaude(GROUP_SYSTEM, [{ role: 'user', content: prompt }], { maxTokens: 600 }),
        ),
      );
      const allowed = new Set(g.messages.map((m) => m.id));
      rows.push({
        kind: 'group_insight',
        group_id: g.group_id,
        theme: g.theme,
        text: out.text,
        message_ids: out.message_ids.filter((id) => allowed.has(id)),
      });
    } catch (e) {
      failures.push(`${g.group_id}/${g.theme}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const t of inputs.themes) {
    if (calls++ >= maxCalls) break;
    if (!t.subtopics?.length) continue;
    const prompt = `Theme: ${t.label}\nAnswers this week: ${t.answers} across ${t.groups} groups\nSubtopics: ${t.subtopics.join(', ')}`;
    try {
      const out = ThemeInsight.parse(
        extractJson(
          await askClaude(THEME_SYSTEM, [{ role: 'user', content: prompt }], { maxTokens: 300 }),
        ),
      );
      rows.push({ kind: 'theme_insight', theme: t.theme, text: out.text, answers: t.answers });
    } catch (e) {
      failures.push(`${t.theme}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const { data: saved, error: saveError } = rows.length
    ? await db.rpc('admin_tldr_save_insights', { p_rows: rows })
    : { data: 0, error: null };
  await logRun(
    db,
    'tldr_summary',
    saveError || failures.length ? 'error' : 'ok',
    { saved, failures: failures.slice(0, 10) },
    saveError?.message ?? failures[0],
  );
  if (saveError) return { step: 'summarise', done: 0, error: saveError.message };
  return { step: 'summarise', done: Number(saved ?? 0), error: failures[0] };
}

export async function markHot(db: SupabaseClient): Promise<StepResult> {
  const { data, error } = await db.rpc('admin_tldr_hot');
  if (error) return { step: 'hot', done: 0, error: error.message };
  return { step: 'hot', done: ((data ?? []) as string[]).length };
}

export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}
