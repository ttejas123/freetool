import type { Metadata } from 'next';
import type { Portfolio } from '@/data/portfolios';

/** Title, description and share picture of one person's portfolio page. */
export const portfolioMetadata = (p: Portfolio): Metadata => {
  const title = `${p.name} — ${p.role}`;
  const url = `https://www.freetool.shop/about/${p.slug}/`;
  const images = [`https://www.freetool.shop/images/team/${p.slug}.jpg`];
  return {
    title,
    description: p.intro,
    openGraph: { title, description: p.intro, type: 'profile', url, images },
    twitter: { card: 'summary_large_image', title, description: p.intro, images },
    alternates: { canonical: url },
  };
};
