import './globals.css';
import type { Metadata } from 'next';
import UpdateNotice from './lib/update-notice';
import { themeBootScript } from './lib/theme';
import './theme-dark.css';

export const metadata: Metadata = {
  title: 'MONEO',
  description: 'MONEO Finance · Seu dinheiro, sob seu controle.',
  openGraph: {
    images: [
      {
        url: 'https://bolt.new/static/og_default.png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    images: [
      {
        url: 'https://bolt.new/static/og_default.png',
      },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootScript }} /></head>
      <body>{children}<UpdateNotice /></body>
    </html>
  );
}
