import Link from 'next/link';

import { adminRpc, adminSession } from '@/lib/supabaseServer';

import { ago } from '../ui';

export type Thread = {
  id: string;
  is_official: boolean;
  status: string;
  is_request: boolean;
  last_message_at: string | null;
  other: { id: string; name: string | null; product_name: string | null };
  last: { body: string; sender_id: string; deleted: boolean; has_media: boolean } | null;
  unread: number;
};

export default async function Inbox() {
  const { session } = await adminSession();
  const threads = (await adminRpc<Thread[]>('my_threads')).filter((t) => t.is_official);

  return (
    <>
      <h1>Jaryd inbox</h1>
      {!session?.isOfficial ? (
        <p className="adm-flash">You’re signed in as {session?.name ?? 'an admin'}, not the official Jaryd account. This shows your own DMs.</p>
      ) : null}
      {threads.length === 0 ? <p className="adm-muted">No conversations yet.</p> : null}
      <table className="adm-table">
        <tbody>
          {threads.map((t) => (
            <tr key={t.id}>
              <td>
                <Link href={`/admin/inbox/${t.id}`}>
                  <strong>{t.other.name ?? 'No name'}</strong>
                </Link>
                {t.other.product_name ? <span className="adm-muted"> · {t.other.product_name}</span> : null}
              </td>
              <td className="adm-muted">
                {t.last ? (t.last.deleted ? 'Deleted' : t.last.body || (t.last.has_media ? 'Photo' : '')) : ''}
              </td>
              <td>{t.unread > 0 ? <span className="adm-pill red">{t.unread}</span> : null}</td>
              <td className="adm-muted">{ago(t.last_message_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
