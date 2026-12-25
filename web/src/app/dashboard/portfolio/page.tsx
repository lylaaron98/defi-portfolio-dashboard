import { PortfolioPage } from "@/features/portfolio/components/portfolio-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Portfolio" };

export default async function PortfolioRoute() {
  await guardPage(ROUTES.PORTFOLIO);
  const { source, data } = await pageData().holdings();
  return <PortfolioPage portfolio={data} source={source} />;
}
