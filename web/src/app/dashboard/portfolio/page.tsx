import { PortfolioPage } from "@/features/portfolio/components/portfolio-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Portfolio" };

export default async function PortfolioRoute() {
  const { source, data } = await pageData().holdings();
  return <PortfolioPage portfolio={data} source={source} />;
}
