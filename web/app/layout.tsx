import type { Metadata } from 'next';
import './globals.css';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'htg.chat', template: '%s · htg.chat' },
  description:
    'Verified founders, grouped by revenue, answering one question a day. See what founders earning more than you are talking about.',
  openGraph: { siteName: 'htg.chat', type: 'website' },
  icons: {
    icon: [
      { url: '/icons/htg-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/icons/htg-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: '/icons/htg-180.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Titan+One&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
