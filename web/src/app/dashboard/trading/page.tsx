import { DemoTesting, TestingPage } from "@/features/testing/components/testing-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Trading" };

interface TradingRouteProps {
  searchParams: Promise<{ result?: string | string[] }>;
}

export default async function TradingRoute({ searchParams }: TradingRouteProps) {
  await guardPage(ROUTES.TRADING);
  if ((await accountInUse()) === "demo") {
    return <DemoTesting runs={(await pageData().testRuns()).data} />;
  }
  const { result } = await searchParams;
  return <TestingPage saved={await pageData().results(Number(result))} />;
}
