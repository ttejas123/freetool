import type { Metadata } from 'next';
import { Services } from '@/views/Services';

export const metadata: Metadata = {
  title: 'Services | FreeTool',
  description:
    'Websites, e-commerce stores, mobile apps, design, custom software, AI automation, backend, growth and support from the FreeTool studio.',
  alternates: { canonical: 'https://www.freetool.shop/services/' },
};

export default function ServicesPage() {
  return <Services />;
}
