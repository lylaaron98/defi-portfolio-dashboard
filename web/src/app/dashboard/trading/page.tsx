import { TestingPage } from "@/features/testing/components/testing-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Trading" };

export default async function TradingRoute() {
  const { source, data } = await pageData().testRuns();
  return <TestingPage runs={data} source={source} />;
}
