import type { Metadata } from 'next';
import { Newsreader } from 'next/font/google';
import { TechNews } from '@/views/TechNews';

/** Editorial serif for the newspaper headlines. Self-hosted by next/font at build time. */
const newsreader = Newsreader({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-news',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Tech News | FreeTool',
  description: 'The Daily Brief: today’s tech news from TechCrunch, Dev.to and Hacker News on one front page.',
  alternates: { canonical: 'https://www.freetool.shop/tech-news/' },
};

export default function TechNewsPage() {
  return (
    <div className={newsreader.variable}>
      <TechNews />
    </div>
  );
}
