import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { APP_STORE_URL, publicAvatarUrl, SITE } from '@/lib/site';
import { inviteStatus } from '@/lib/supabase';

import { GetAppButton } from './GetAppButton';

type Props = { params: Promise<{ code: string }> };

export const revalidate = 60;

function firstName(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] || null;
}

function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const data = await inviteStatus(code);
  if (!data?.valid) return { title: 'Nothing here' };
  const name = firstName(data.inviter?.name);
  const title = name ? `${name} got you in` : 'You got an invite';
  const image = `${SITE}/i/${code}/image`;
  return {
    title,
    description: 'Verified founders, grouped by revenue, answering one question a day.',
    openGraph: {
      title,
      url: `${SITE}/i/${code}`,
      images: [{ url: image, width: 900, height: 1020 }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      images: [image],
    },
  };
}

export default async function InvitePage({ params }: Props) {
  const { code } = await params;
  const data = await inviteStatus(code);
  if (!data?.valid) notFound();
  const name = firstName(data.inviter?.name);
  const fullName = data.inviter?.name?.trim() || 'Founder';
  const product = data.inviter?.product_name;
  const avatar = publicAvatarUrl(data.inviter?.avatar_path);

  return (
    <>
      <div className="invite-head">
        {avatar ? (
          <img className="invite-avatar" src={avatar} alt={fullName} width={72} height={72} />
        ) : (
          <div className="invite-avatar fallback" aria-hidden="true">
            {initialsOf(fullName)}
          </div>
        )}
        <h1>{name ? `${name} got you in` : 'You got an invite'}</h1>
      </div>
      <p className="lede">
        {product
          ? `${name} builds ${product}${data.inviter?.verified && data.inviter.band_label ? ` (${data.inviter.band_label}, verified)` : ''}. `
          : ''}
        htg.chat puts verified founders in groups by revenue. Everyone answers one question a day,
        and answering unlocks the room. You&apos;re placed by your own revenue.
      </p>
      <p className="code">{code.toUpperCase()}</p>
      <GetAppButton code={code} storeUrl={APP_STORE_URL} />
    </>
  );
}
