import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OpenApp } from '@/components/OpenApp';
import { inviteStatus } from '@/lib/supabase';
import { SITE } from '@/lib/site';

type Props = { params: Promise<{ code: string }> };

export const revalidate = 60;

function firstName(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] || null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const data = await inviteStatus(code);
  if (!data?.valid) return { title: 'Nothing here' };
  const name = firstName(data.inviter?.name);
  const title = name ? `${name} invited you to htg.chat` : 'You have an htg.chat invite';
  return {
    title,
    description: 'Verified founders, grouped by revenue, answering one question a day.',
    openGraph: { title, url: `${SITE}/i/${code}` },
  };
}

export default async function InvitePage({ params }: Props) {
  const { code } = await params;
  const data = await inviteStatus(code);
  if (!data?.valid) notFound();
  const name = firstName(data.inviter?.name);
  const product = data.inviter?.product_name;

  return (
    <>
      <h1>{name ? `${name} invited you` : 'You have an invite'}</h1>
      <p className="lede">
        {product
          ? `${name} builds ${product}${data.inviter?.verified && data.inviter.band_label ? ` (${data.inviter.band_label}, verified)` : ''}. `
          : ''}
        htg.chat puts verified founders in groups by revenue. Everyone answers one question a day,
        and answering unlocks the room. You&apos;re placed by your own revenue.
      </p>
      <p className="code">{code.toUpperCase()}</p>
      <OpenApp path={`invite/${code}`} />
    </>
  );
}
