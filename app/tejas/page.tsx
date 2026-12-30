import { Portfolio } from '@/views/Portfolio';
import { PORTFOLIOS } from '@/data/portfolios';
import { portfolioMetadata } from '@/lib/portfolioMetadata';

export const metadata = portfolioMetadata(PORTFOLIOS.tejas);

export default function TejasPage() {
  return <Portfolio person={PORTFOLIOS.tejas} />;
}
