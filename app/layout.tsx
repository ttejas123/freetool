import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppLayout } from '@/components/layout/AppLayout';
import { Figtree } from 'next/font/google';

const figtree = Figtree({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700', '800', '900'],
  variable: '--font-figtree',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#863bff',
};

export const metadata: Metadata = {
  title: 'Free Online Tools - JSON Formatter, CSV to Table, Text Converter & More',
  description:
    'Free online tools like JSON formatter, CSV to table converter, text formatter, and developer utilities. Fast, private, and browser-based.',
  applicationName: 'Free Tool',
  robots: { index: true, follow: true },
  openGraph: {
    title: 'Free Online Tools - JSON Formatter, CSV to Table, Text Converter & More',
    description:
      'Free online tools like JSON formatter, CSV to table converter, text formatter, and developer utilities.',
    type: 'website',
    url: 'https://www.freetool.shop/',
    siteName: 'Free Tool',
    images: [{ url: 'https://www.freetool.shop/og-image.jpg' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Online Tools - JSON Formatter, CSV to Table, Text Converter & More',
    description: 'Fast, private, browser-based developer tools.',
    images: ['https://www.freetool.shop/og-image.jpg'],
  },
  alternates: {
    canonical: 'https://www.freetool.shop/',
  },
  other: {
    'google-adsense-account': 'ca-pub-9538506658422753',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={figtree.variable}>
      <head>
        {/* Saved dark theme, before the first paint (the store in src/store saves it) */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(JSON.parse(localStorage.getItem('dev-tools-storage')).state.theme==='dark')document.documentElement.classList.add('dark')}catch(e){}`,
          }}
        />

        {/* Icons */}
        <link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
        <link rel="icon" type="image/png" href="/icon-192.png?v=2" sizes="192x192" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2" />

        {/* Performance: Preconnect */}
        <link rel="preconnect" href="https://www.googletagmanager.com" />
        <link rel="preconnect" href="https://pagead2.googlesyndication.com" />

        {/* Manifest */}
        <link rel="manifest" href="/manifest.json" />

        {/* Structured Data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'Free Tool',
              url: 'https://www.freetool.shop/',
              publisher: {
                '@type': 'Organization',
                name: 'Free Tool',
                logo: {
                  '@type': 'ImageObject',
                  url: 'https://www.freetool.shop/icon-192.webp',
                },
              },
            }),
          }}
        />

      </head>
      <body suppressHydrationWarning>
        {/* No Suspense here: it would hide a page that can't be rendered to HTML; without it the build fails */}
        <AppLayout>{children}</AppLayout>
      </body>
    </html>
  );
}
