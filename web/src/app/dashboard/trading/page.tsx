import { TestingPage } from "@/features/testing/components/testing-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Trading" };

interface TradingRouteProps {
  searchParams: Promise<{ result?: string | string[] }>;
}

export default async function TradingRoute({ searchParams }: TradingRouteProps) {
  await guardPage(ROUTES.TRADING);
  const { result } = await searchParams;
  const saved = await pageData().results(Number(result));
  if (saved) return <TestingPage runs={[]} saved={saved} source={null} />;
  const { source, data } = await pageData().testRuns();
  return <TestingPage runs={data} source={source} />;
}
