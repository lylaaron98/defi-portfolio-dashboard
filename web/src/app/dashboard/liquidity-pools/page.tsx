import { PoolsPage } from "@/features/pools/components/pools-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Liquidity pools" };

export default async function PoolsRoute() {
  const { source, data } = await pageData().pools();
  return <PoolsPage pools={data} source={source} />;
}
