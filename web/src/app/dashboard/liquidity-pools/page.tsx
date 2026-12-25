import { PoolsPage } from "@/features/pools/components/pools-page";
import { RealPoolsPage } from "@/features/pools/components/real-pools-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Liquidity pools" };

export default async function PoolsRoute() {
  await guardPage(ROUTES.LIQUIDITY_POOLS);
  const real = await pageData().realPools();
  if (real) return <RealPoolsPage {...real} />;
  const { source, data } = await pageData().pools();
  return <PoolsPage pools={data} source={source} />;
}
