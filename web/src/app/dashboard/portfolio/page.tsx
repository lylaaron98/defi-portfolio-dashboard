import { DemoPortfolio, RealPortfolio } from "@/features/portfolio/components/portfolio-page";
import { exchangeRates } from "@/server/exchange-rates";
import { pageData } from "@/server/page-data";
import { demoStart } from "@/server/page-data/samples/holdings";
import { sharePrices } from "@/server/share-prices";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage, refusal } from "@/server/accounts";
import { onOwnComputer } from "@/server/real-prices";
import { headers } from "next/headers";

export const metadata = { title: "Portfolio" };

export default async function PortfolioRoute() {
  await guardPage(ROUTES.PORTFOLIO);
  if ((await accountInUse()) === "real") {
    const exchanges = onOwnComputer({ headers: await headers() }) && !(await refusal("owner"));
    return <RealPortfolio exchanges={exchanges} rates={await exchangeRates()} />;
  }
  // Genuine prices where they may show, on made-up holdings
  const [found, rates] = await Promise.all([sharePrices(), exchangeRates()]);
  const shares = found === "failed" ? null : found;
  const { data } = await pageData().holdings(shares);
  return (
    <DemoPortfolio
      failed={found === "failed"}
      moved={Object.fromEntries(data.holdings.map(({ id, change }) => [id, change]))}
      rates={rates}
      shares={shares}
      start={demoStart(data)}
    />
  );
}
