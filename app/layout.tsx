import './globals.css';
import type { Metadata, Viewport } from 'next';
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

// maximumScale 1: no iPhone, campos com fonte menor que 16px fazem o Safari dar zoom ao tocar
// e a tela fica ampliada depois. O iOS continua deixando ampliar com os dedos.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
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
