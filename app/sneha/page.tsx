import { Portfolio } from '@/views/Portfolio';
import { PORTFOLIOS } from '@/data/portfolios';
import { portfolioMetadata } from '@/lib/portfolioMetadata';

export const metadata = portfolioMetadata(PORTFOLIOS.sneha);

export default function SnehaPage() {
  return <Portfolio person={PORTFOLIOS.sneha} />;
}
