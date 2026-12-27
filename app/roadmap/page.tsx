import type { Metadata } from 'next';
import { Roadmap } from '@/views/Roadmap';

export const metadata: Metadata = {
  title: 'Roadmap | FreeTool',
  description: 'The free tools we are making now, what comes next and what we shipped lately.',
  alternates: { canonical: 'https://www.freetool.shop/roadmap/' },
};

export default function RoadmapPage() {
  return <Roadmap />;
}
