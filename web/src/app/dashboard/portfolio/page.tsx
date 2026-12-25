import { DemoPortfolio, RealPortfolio } from "@/features/portfolio/components/portfolio-page";
import { pageData } from "@/server/page-data";
import { demoStart } from "@/server/page-data/samples/holdings";
import { sharePrices } from "@/server/share-prices";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Portfolio" };

export default async function PortfolioRoute() {
  await guardPage(ROUTES.PORTFOLIO);
  if ((await accountInUse()) === "real") return <RealPortfolio />;
  // Genuine prices where they may show, on made-up holdings
  const found = await sharePrices();
  const shares = found === "failed" ? null : found;
  const { data } = await pageData().holdings(shares);
  return (
    <DemoPortfolio
      failed={found === "failed"}
      moved={Object.fromEntries(data.holdings.map(({ id, change }) => [id, change]))}
      shares={shares}
      start={demoStart(data)}
    />
  );
}
