import type { Metadata } from 'next';
import { Terms } from '@/views/Terms';

export const metadata: Metadata = {
  title: 'Terms of Service | FreeTool',
  description: 'FreeTool’s terms of service, in plain words: free to use, use it fairly, and no guarantees.',
  alternates: { canonical: 'https://www.freetool.shop/terms/' },
};

export default function TermsPage() {
  return <Terms />;
}
