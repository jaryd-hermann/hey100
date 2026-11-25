import Link from 'next/link';
import { notFound } from 'next/navigation';

import { adminRpc, adminSession, serverSupabase } from '@/lib/supabaseServer';

import { replyDm } from '../../actions';
import { ago, Back, Flash } from '../../ui';
import type { Thread } from '../page';

type Message = { id: string; sender_id: string; body: string; created_at: string; hidden_at: string | null; deleted_at: string | null };

export default async function ThreadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { session } = await adminSession();
  const thread = (await adminRpc<Thread[]>('my_threads')).find((t) => t.id === id);
  if (!thread || !session) notFound();

  const db = await serverSupabase();
  const { data } = await db
    .from('dm_messages')
    .select('id, sender_id, body, created_at, hidden_at, deleted_at')
    .eq('thread_id', id)
    .order('created_at', { ascending: true })
    .limit(500);
  const messages = (data ?? []) as Message[];
  await db.from('dm_participants').update({ last_read_at: new Date().toISOString() }).eq('thread_id', id).eq('user_id', session.userId);

  const here = `/admin/inbox/${id}`;
  return (
    <>
      <p>
        <Link href="/admin/inbox">‹ Inbox</Link>
      </p>
      <h1>
        {thread.other.name ?? 'No name'}
        {thread.other.product_name ? <span className="adm-muted"> · {thread.other.product_name}</span> : null}
      </h1>
      <Flash error={sp.error} />
      <div className="adm-stack">
        {messages.map((m) => (
          <div key={m.id} className={`adm-bubble${m.sender_id === session.userId ? ' mine' : ''}`}>
            {m.deleted_at ? <em className="adm-muted">Deleted</em> : m.body}
            <div className="adm-muted adm-small">
              {ago(m.created_at)}
              {m.hidden_at ? ' · hidden' : ''}
            </div>
          </div>
        ))}
      </div>
      <form action={replyDm} className="adm-stack" style={{ marginTop: 14 }}>
        <Back to={here} />
        <input type="hidden" name="thread" value={id} />
        <textarea className="adm-textarea" name="body" rows={3} placeholder="Reply…" required />
        <div>
          <button className="adm-btn adm-primary">Send</button>
        </div>
      </form>
    </>
  );
}
