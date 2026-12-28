import type { Metadata } from 'next';
import { PrivacyPolicy } from '@/views/PrivacyPolicy';

export const metadata: Metadata = {
  title: 'Privacy Policy | FreeTool',
  description: 'How FreeTool handles your data: most tools run in your browser, so your files never leave your device. What we collect, what we don’t, and your rights.',
  alternates: { canonical: 'https://www.freetool.shop/privacy-policy/' },
};

export default function PrivacyPolicyPage() {
  return <PrivacyPolicy />;
}
