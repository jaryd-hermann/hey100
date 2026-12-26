import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

import { publicAvatarUrl } from '@/lib/site';
import { inviteStatus } from '@/lib/supabase';

export const revalidate = 300;

const font = (file: string) => readFile(join(process.cwd(), 'assets/fonts', file));

async function loadAvatarDataUri(path: string | null | undefined): Promise<string | null> {
  const url = publicAvatarUrl(path);
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || 'image/jpeg';
    if (!type.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    return `data:${type};base64,${Buffer.from(buf).toString('base64')}`;
  } catch {
    return null;
  }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** Rich OG media card for /i/[code] links (iMessage, WhatsApp, X, Slack). */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const data = await inviteStatus(code);
  if (!data?.valid) return new Response('Not found', { status: 404 });

  const fullName = data.inviter?.name?.trim() || 'A founder';
  const [inter, interBold, avatarUri] = await Promise.all([
    font('Inter_400Regular.ttf'),
    font('Inter_700Bold.ttf'),
    loadAvatarDataUri(data.inviter?.avatar_path),
  ]);

  const nameFontSize = fullName.length > 20 ? 44 : fullName.length > 14 ? 54 : 62;

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'relative',
        padding: '74px 48px 46px',
        fontFamily: 'Inter',
        background:
          'radial-gradient(circle at 50% 42%, #1D2952 0%, #2B3965 44%, #6D7794 68%, #C9CDD5 85%, #E3E5EA 100%)',
      }}
    >
      {/* Notification badge */}
      <div
        style={{
          position: 'absolute',
          top: 28,
          right: 28,
          width: 112,
          height: 112,
          borderRadius: 56,
          background: '#FF3B30',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#FFFFFF',
          fontSize: 64,
          fontWeight: 700,
          boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
        }}
      >
        1
      </div>

      {/* Avatar + overlapping name pill + subtitle */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          width: '100%',
        }}
      >
        <div
          style={{
            width: 472,
            height: 472,
            borderRadius: 236,
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#171A18',
            boxShadow: '0 16px 48px rgba(0,0,0,0.32)',
          }}
        >
          {avatarUri ? (
            <img
              src={avatarUri}
              alt={fullName}
              width={472}
              height={472}
              style={{ width: 472, height: 472, objectFit: 'cover' }}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                height: '100%',
                background: '#232825',
                color: '#FFFFFF',
                fontSize: 164,
                fontWeight: 700,
              }}
            >
              {initialsOf(fullName)}
            </div>
          )}
        </div>

        {/* White pill with inviter name */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#FFFFFF',
            borderRadius: 999,
            padding: '18px 48px',
            marginTop: -62,
            maxWidth: '94%',
            boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
          }}
        >
          <div
            style={{
              color: '#111111',
              fontSize: nameFontSize,
              fontWeight: 700,
              letterSpacing: -1.5,
              lineHeight: 1.1,
            }}
          >
            {fullName}
          </div>
        </div>

        {/* Subtitle */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            marginTop: 34,
          }}
        >
          <div
            style={{
              color: '#FFFFFF',
              fontSize: 40,
              fontWeight: 700,
              letterSpacing: -0.6,
              textShadow: '0 2px 14px rgba(0,0,0,0.35)',
            }}
          >
            I gave you my invite
          </div>
          <svg
            width="44"
            height="34"
            viewBox="0 0 44 34"
            fill="none"
            style={{ transform: 'rotate(-10deg)' }}
          >
            <path
              d="M4 6C4 3.79086 5.79086 2 8 2H36C38.2091 2 40 3.79086 40 6V12.5C37.5147 12.5 35.5 14.5147 35.5 17C35.5 19.4853 37.5147 21.5 40 21.5V28C40 30.2091 38.2091 32 36 32H8C5.79086 32 4 30.2091 4 28V21.5C6.48528 21.5 8.5 19.4853 8.5 17C8.5 14.5147 6.48528 12.5 4 12.5V6Z"
              fill="#FFFFFF"
            />
          </svg>
        </div>
      </div>

      {/* Big lime green accept CTA */}
      <div
        style={{
          width: '100%',
          height: 126,
          borderRadius: 63,
          background: '#00FF00',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 10px 30px rgba(0,0,0,0.14)',
        }}
      >
        <div
          style={{
            color: '#111111',
            fontSize: 52,
            fontWeight: 700,
            letterSpacing: -1,
          }}
        >
          accept
        </div>
      </div>
    </div>,
    {
      width: 900,
      height: 1020,
      fonts: [
        { name: 'Inter', data: inter, weight: 400 },
        { name: 'Inter', data: interBold, weight: 700 },
      ],
    },
  );
}
