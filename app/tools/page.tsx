import type { Metadata } from 'next';
import { ToolsDirectory } from '@/views/ToolsDirectory';

export const metadata: Metadata = {
  title: 'All Tools | FreeTool',
  description: 'Every FreeTool utility in one place: free, private tools for developers, designers and writers that run right in your browser.',
  alternates: { canonical: 'https://www.freetool.shop/tools/' },
};

export default function ToolsPage() {
  return <ToolsDirectory />;
}
