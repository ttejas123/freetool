import { Portfolio } from '@/views/Portfolio';
import { PORTFOLIOS } from '@/data/portfolios';
import { portfolioMetadata } from '@/lib/portfolioMetadata';

/** /about/tejas, /about/khushboo and /about/sneha. The short /tejas etc. show the same page. */
type Props = { params: Promise<{ person: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(PORTFOLIOS).map((person) => ({ person }));

const find = async ({ params }: Props) => PORTFOLIOS[(await params).person as keyof typeof PORTFOLIOS];

export const generateMetadata = async (props: Props) => portfolioMetadata(await find(props));

export default async function PersonPage(props: Props) {
  return <Portfolio person={await find(props)} />;
}
