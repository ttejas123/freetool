import type { Metadata } from 'next';
import { CookiePolicy } from '@/views/CookiePolicy';

export const metadata: Metadata = {
  title: 'Cookie Policy | FreeTool',
  description: 'Which cookies and browser storage FreeTool uses, why, and how to change your choice. Google Analytics and AdSense load only after you accept.',
  alternates: { canonical: 'https://www.freetool.shop/cookie-policy/' },
};

export default function CookiePolicyPage() {
  return <CookiePolicy />;
}
