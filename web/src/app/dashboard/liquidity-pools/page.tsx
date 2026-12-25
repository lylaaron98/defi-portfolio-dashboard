import { PoolsPage } from "@/features/pools/components/pools-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Liquidity pools" };

export default async function PoolsRoute() {
  await guardPage(ROUTES.LIQUIDITY_POOLS);
  const { source, data } = await pageData().pools();
  return <PoolsPage pools={data} source={source} />;
}
