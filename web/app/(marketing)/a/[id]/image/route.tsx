import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

import { answerShare } from '@/lib/supabase';

export const revalidate = 300;

const font = (file: string) => readFile(join(process.cwd(), 'assets/fonts', file));

/** [C4] The share card as a PNG: 1080×1080, or 1080×1920 with `?format=story`. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await answerShare(id);
  if (!card) return new Response('Not found', { status: 404 });
  const story = new URL(req.url).searchParams.get('format') === 'story';
  const [inter, interBold, mono, monoBold] = await Promise.all([
    font('Inter_400Regular.ttf'),
    font('Inter_700Bold.ttf'),
    font('JetBrainsMono_500Medium.ttf'),
    font('JetBrainsMono_700Bold.ttf'),
  ]);
  const body = card.body.length > 320 ? `${card.body.slice(0, 317)}…` : card.body;

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        fontFamily: 'Inter',
        background: '#0E100F',
        padding: story ? '260px 70px' : 70,
      }}
    >
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          background: '#FFFF00',
          borderRadius: 56,
          padding: 70,
          color: '#111',
        }}
      >
        <div
          style={{ fontFamily: 'Mono', fontSize: 28, fontWeight: 700, letterSpacing: 2 }}
        >{`${card.band_label.toUpperCase()} FOUNDERS WERE ASKED`}</div>
        <div
          style={{
            fontFamily: 'Mono',
            fontSize: card.question.length > 90 ? 48 : 56,
            fontWeight: 500,
            lineHeight: 1.2,
            letterSpacing: -1.5,
            marginTop: 30,
          }}
        >
          {card.question}
        </div>
        <div
          style={{
            display: 'flex',
            background: '#FFFFFF',
            borderRadius: 36,
            padding: '40px 44px',
            marginTop: 44,
            fontSize: body.length > 200 ? 34 : 40,
            lineHeight: 1.35,
          }}
        >
          {`“${body}”`}
        </div>
        <div style={{ display: 'flex', flex: 1 }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 32, fontWeight: 700 }}>
            {card.name ? [card.name, card.product_name].filter(Boolean).join(' · ') : ''}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              fontFamily: 'Mono',
              fontSize: 38,
              fontWeight: 700,
            }}
          >
            <span>HTG</span>
            <span
              style={{
                background: '#00FF00',
                borderRadius: 10,
                padding: '2px 12px',
                marginLeft: 8,
              }}
            >
              .CHAT
            </span>
          </div>
        </div>
      </div>
    </div>,
    {
      width: 1080,
      height: story ? 1920 : 1080,
      fonts: [
        { name: 'Inter', data: inter, weight: 400 },
        { name: 'Inter', data: interBold, weight: 700 },
        { name: 'Mono', data: mono, weight: 500 },
        { name: 'Mono', data: monoBold, weight: 700 },
      ],
    },
  );
}
