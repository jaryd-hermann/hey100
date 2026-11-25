import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { askClaude, MODEL } from './ai';
import { supabaseUrl } from './env';

/** Plan §6.4. Inputs come from admin_agent_context: aggregates only, no names. */
export type AgentContext = {
  group_id: string;
  band: string;
  band_id: string;
  kind: 'band_all' | 'category' | 'mixed';
  category: string | null;
  for_date: string;
  candidates_wanted: number;
  member_count: number;
  active_answerers_7d: number;
  category_mix: Record<string, number>;
  products: string[];
  recent_questions: { date: string; text: string; theme: string | null; source: string; answer_rate: number; replies: number; reactions: number; avg_answer_length: number }[];
  recent_themes: Record<string, number>;
  last_3_themes: string[];
  neighbour_hits: { text: string; theme: string | null; band: string; answer_rate: number }[];
  open_candidates: string[];
  bank: { text: string; theme: string }[];
};

const THEMES = ['pricing', 'hiring', 'channels', 'retention', 'fundraising', 'tooling', 'product', 'ops', 'burnout'] as const;

const Output = z.object({
  candidates: z
    .array(
      z.object({
        text: z.string().min(5).max(140),
        theme: z.enum(THEMES),
        rationale: z.string().max(500),
        expected_answer_rate: z.enum(['low', 'med', 'high']),
        novelty_note: z.string().max(300).optional().default(''),
      }),
    )
    .min(1),
});
export type Candidate = z.infer<typeof Output>['candidates'][number];

const SIMILARITY_LIMIT = 0.88;
const LEXICAL_LIMIT = 0.6;

export function serviceClient(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl() || !key) throw new Error('supabase_service_unconfigured');
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const SYSTEM = `You write tomorrow's daily question for a private group chat of verified indie founders at the same revenue band. Everyone answers the same question, and answering unlocks the room, so the question decides whether the day is good.

Rules for every candidate:
- One sentence, at most 140 characters, ending with a question mark.
- Answerable in 1 to 3 sentences from the founder's own experience. No hypotheticals about other people.
- Specific to the group's stage (the revenue band) and, if given, its category.
- Never a yes/no question. Never ask anyone to reveal exact revenue or MRR figures.
- Do not reuse any theme in last_3_themes. At most one candidate per theme.
- Do not repeat or closely paraphrase any recent question, open candidate or neighbour question.
- Groups under 15 members get more personal, easy-to-answer questions; larger groups get more specific, tactical ones.
- Prefer themes and formats that historically got high answer_rate in this group or neighbouring groups; avoid what got low engagement.
- Plain language. No emoji, no hashtags, no "As a founder".

Reply with JSON only, no prose, in exactly this shape:
{"candidates":[{"text":"…","theme":"pricing|hiring|channels|retention|fundraising|tooling|product|ops|burnout","rationale":"why this fits this group now","expected_answer_rate":"low|med|high","novelty_note":"how it differs from recent questions"}]}
Return exactly N candidates, ordered best first.`;

function prompt(ctx: AgentContext, n: number, avoid: string[]): string {
  const coldStart = ctx.recent_questions.length < 5;
  return [
    `N = ${n}`,
    `Group: ${ctx.band}${ctx.category ? ` · ${ctx.category}` : ctx.kind === 'mixed' ? ' · Mixed' : ' · All categories'}, ${ctx.member_count} members, ${ctx.active_answerers_7d} answered in the last 7 days.`,
    `Question date: ${ctx.for_date}`,
    `Category mix: ${JSON.stringify(ctx.category_mix)}`,
    `What members build (one-liners): ${JSON.stringify(ctx.products)}`,
    `Recent questions in this group, newest first: ${JSON.stringify(ctx.recent_questions)}`,
    `Theme counts, last 14 days: ${JSON.stringify(ctx.recent_themes)}`,
    `last_3_themes: ${JSON.stringify(ctx.last_3_themes)}`,
    `Strong questions in neighbouring bands (30 days): ${JSON.stringify(ctx.neighbour_hits)}`,
    `Open member submissions for the same day (do not duplicate): ${JSON.stringify(ctx.open_candidates)}`,
    coldStart
      ? `This group has little history. Start from this curated bank, pick and adapt the best fits for the band, and rank them: ${JSON.stringify(ctx.bank)}`
      : `Curated bank you may adapt: ${JSON.stringify(ctx.bank.slice(0, 12))}`,
    avoid.length ? `Already rejected as too similar, do not resemble these: ${JSON.stringify(avoid)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function parse(reply: string): Candidate[] {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('agent_no_json');
  return Output.parse(JSON.parse(reply.slice(start, end + 1))).candidates;
}

async function embed(texts: string[]): Promise<number[][] | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key || !texts.length) return null;
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: 'text-embedding-3-small', input: texts }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { data: { embedding: number[] }[] };
  return json.data.map((d) => d.embedding);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2));

function jaccard(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let both = 0;
  for (const w of wa) if (wb.has(w)) both++;
  return both / (wa.size + wb.size - both);
}

/** Drops candidates too close to recent questions, open candidates or each other. */
async function dedupe(candidates: Candidate[], existing: string[]): Promise<{ kept: Candidate[]; dropped: string[] }> {
  const vectors = await embed([...existing, ...candidates.map((c) => c.text)]);
  const kept: Candidate[] = [];
  const keptVectors: number[][] = [];
  const dropped: string[] = [];
  const pastVectors = vectors?.slice(0, existing.length) ?? [];

  candidates.forEach((cand, i) => {
    let tooClose: boolean;
    if (vectors) {
      const v = vectors[existing.length + i];
      tooClose = [...pastVectors, ...keptVectors].some((p) => cosine(p, v) >= SIMILARITY_LIMIT);
      if (!tooClose) keptVectors.push(v);
    } else {
      tooClose = [...existing, ...kept.map((k) => k.text)].some((p) => jaccard(p, cand.text) >= LEXICAL_LIMIT);
    }
    if (tooClose) dropped.push(cand.text);
    else kept.push(cand);
  });
  return { kept, dropped };
}

export type GroupRun = { group_id: string; status: 'ok' | 'error' | 'skipped'; inserted: number; error?: string };

/** One group: context → Claude → validate → dedupe (regenerate once) → insert. Logged to ai_runs. */
export async function runForGroup(db: SupabaseClient, groupId: string): Promise<GroupRun> {
  const { data: ctx, error } = await db.rpc('admin_agent_context', { p_group: groupId });
  if (error || !ctx) return { group_id: groupId, status: 'error', inserted: 0, error: error?.message ?? 'no_context' };
  const context = ctx as AgentContext;
  const want = Math.max(1, Math.min(context.candidates_wanted || 3, 6));
  const existing = [...context.recent_questions.map((q) => q.text), ...context.open_candidates];

  const meta: Record<string, unknown> = { for_date: context.for_date, wanted: want, embeddings: !!process.env.OPENAI_API_KEY };
  try {
    let { kept, dropped } = await dedupe(parse(await askClaude(SYSTEM, [{ role: 'user', content: prompt(context, want, []) }], { maxTokens: 2000 })), existing);
    meta.dropped_first = dropped;
    if (kept.length < want && dropped.length) {
      const retry = await dedupe(
        parse(await askClaude(SYSTEM, [{ role: 'user', content: prompt(context, want - kept.length, dropped) }], { maxTokens: 2000 })),
        [...existing, ...kept.map((k) => k.text)],
      );
      kept = [...kept, ...retry.kept].slice(0, want);
      meta.dropped_retry = retry.dropped;
    }
    meta.candidates = kept;

    const { data: runId } = await db.rpc('admin_log_ai_run', {
      p_kind: 'question_agent',
      p_group: groupId,
      p_model: MODEL,
      p_input_tokens: null,
      p_output_tokens: null,
      p_status: kept.length ? 'ok' : 'skipped',
      p_error: null,
      p_meta: meta,
    });
    const { data: inserted, error: insertError } = await db.rpc('admin_add_ai_candidates', {
      p_group: groupId,
      p_run: runId,
      p_items: kept.map((k) => ({ text: k.text, theme: k.theme, rationale: k.rationale })),
    });
    if (insertError) throw new Error(insertError.message);
    return { group_id: groupId, status: kept.length ? 'ok' : 'skipped', inserted: Number(inserted ?? 0) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.rpc('admin_log_ai_run', {
      p_kind: 'question_agent',
      p_group: groupId,
      p_model: MODEL,
      p_input_tokens: null,
      p_output_tokens: null,
      p_status: 'error',
      p_error: message.slice(0, 500),
      p_meta: meta,
    });
    return { group_id: groupId, status: 'error', inserted: 0, error: message };
  }
}

/** Local hour in a group's timezone. */
export function localHour(timezone: string, now = new Date()): number {
  try {
    return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: timezone }).format(now));
  } catch {
    return now.getUTCHours();
  }
}
