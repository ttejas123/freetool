import { Portfolio } from '@/views/Portfolio';
import { PORTFOLIOS } from '@/data/portfolios';
import { portfolioMetadata } from '@/lib/portfolioMetadata';

export const metadata = portfolioMetadata(PORTFOLIOS.khushboo);

export default function KhushbooPage() {
  return <Portfolio person={PORTFOLIOS.khushboo} />;
}
