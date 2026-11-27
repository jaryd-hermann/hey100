import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OpenApp } from '@/components/OpenApp';
import { answerShare } from '@/lib/supabase';
import { SITE } from '@/lib/site';

type Props = { params: Promise<{ id: string }> };

export const revalidate = 300;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const card = await answerShare(id);
  if (!card) return { title: 'Nothing here' };
  const title = `${card.band_label.toUpperCase()} founders were asked: ${card.question}`;
  const image = `${SITE}/a/${id}/image`;
  return {
    title,
    description: card.body.slice(0, 200),
    openGraph: {
      title,
      description: card.body.slice(0, 200),
      url: `${SITE}/a/${id}`,
      images: [{ url: image, width: 1080, height: 1080 }],
    },
    twitter: { card: 'summary_large_image', title, images: [image] },
  };
}

/** [C4] Public page for an answer its author chose to share. */
export default async function AnswerSharePage({ params }: Props) {
  const { id } = await params;
  const card = await answerShare(id);
  if (!card) notFound();

  return (
    <>
      <div className="share-card">
        <p className="share-asked">{card.band_label.toUpperCase()} FOUNDERS WERE ASKED</p>
        <h1 className="share-question">{card.question}</h1>
        <blockquote className="share-quote">&ldquo;{card.body}&rdquo;</blockquote>
        {card.name ? (
          <p className="share-author">
            {[card.name, card.product_name].filter(Boolean).join(' · ')}
          </p>
        ) : null}
      </div>
      <p className="lede">
        On htg.chat, verified founders are grouped by revenue and answer one question a day.
        Answering unlocks everyone else&apos;s.
      </p>
      <OpenApp path="" label="Get htg.chat on the App Store" />
    </>
  );
}
