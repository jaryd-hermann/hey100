import { bearerToken, embed, streamClaude, userRpc } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Source = {
  message_id: string;
  label: string;
  question: string;
  body: string;
  author: string;
  mine: boolean;
};
type Prepared = {
  asks_left: number | null;
  sources: Source[];
  insights: { text: string; theme: string; label: string | null }[];
  history: { question: string; answer: string | null }[];
};

const SYSTEM = `You are TLDR inside htg.chat, where verified founders answer one daily question in revenue-banded group chats. You answer a founder's question using only the numbered sources (their answers) and digest insights given to you.

- 2 to 5 sentences of plain prose. Lead with the answer, then the useful specifics.
- Cite sources inline with their number in square brackets, like [2] or [1][3]. Only cite numbers you were given.
- Use first names as given and the group label when it helps ("in $5–10k"). Never invent figures, names or sources.
- If the sources don't cover the question, say so in one sentence and suggest asking their group.
- No headings, no bullet lists, no markdown.`;

const CITE = /\[(\d{1,2})\]/g;

/**
 * [R10] Ask (plan §8.4). Streams NDJSON lines: {type:'text',text} while Claude writes,
 * then {type:'done',result} or {type:'error',error}. Retrieval, quota and citations are
 * enforced by tldr_ask_prepare / tldr_ask_finish as the signed-in user.
 */
export async function POST(req: Request) {
  const jwt = bearerToken(req);
  if (!jwt) return Response.json({ error: 'unauthorized' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY)
    return Response.json({ error: 'ai_unconfigured' }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as {
    question?: string;
    conversation_id?: string | null;
  };
  const question = String(body.question ?? '').trim();
  const conversation = body.conversation_id || null;

  const vector = (await embed([question]).catch(() => null))?.[0];
  let prepared: Prepared;
  try {
    prepared = await userRpc<Prepared>(jwt, 'tldr_ask_prepare', {
      p_question: question,
      p_conversation: conversation,
      p_embedding: vector ? `[${vector.join(',')}]` : null,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'failed';
    const status =
      message === 'ask_quota'
        ? 402
        : message === 'unauthorized'
          ? 401
          : message === 'plan_required'
            ? 403
            : 400;
    return Response.json({ error: message }, { status });
  }

  const sources = prepared.sources.slice(0, 16);
  const context = [
    sources.length
      ? sources
          .map(
            (s, i) =>
              `[${i + 1}] ${s.author} in ${s.label}${s.mine ? ' (their own group)' : ''}, on "${s.question}":\n${s.body}`,
          )
          .join('\n\n')
      : 'No sources match.',
    prepared.insights.length
      ? `Digest insights:\n${prepared.insights.map((i) => `- ${i.label ? `${i.label}: ` : ''}${i.text}`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const turns = [
    ...prepared.history.flatMap((h) => [
      { role: 'user', content: h.question },
      { role: 'assistant', content: h.answer ?? '' },
    ]),
    { role: 'user', content: `${context}\n\nQuestion: ${question}` },
  ];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (line: unknown) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      let answer = '';
      try {
        if (sources.length) {
          for await (const chunk of streamClaude(SYSTEM, turns, { maxTokens: 900 })) {
            answer += chunk;
            send({ type: 'text', text: chunk });
          }
        }
        const cited = [...new Set([...answer.matchAll(CITE)].map((m) => Number(m[1]) - 1))]
          .filter((i) => i >= 0 && i < sources.length)
          .map((i) => sources[i].message_id);
        const clean = answer
          .replace(/\s?(\[\d{1,2}\])+/g, '')
          .replace(/\s+([.,;:])/g, '$1')
          .trim();
        const result = await userRpc(jwt, 'tldr_ask_finish', {
          p_question: question,
          p_answer: clean,
          p_message_ids: cited,
          p_conversation: conversation,
        });
        send({ type: 'done', result });
      } catch (e) {
        send({ type: 'error', error: e instanceof Error ? e.message : 'failed' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
  });
}
