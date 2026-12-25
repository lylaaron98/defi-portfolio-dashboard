import { PoolsPage } from "@/features/pools/components/pools-page";
import { RealPoolsPage } from "@/features/pools/components/real-pools-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Liquidity pools" };

export default async function PoolsRoute() {
  await guardPage(ROUTES.LIQUIDITY_POOLS);
  const real = await pageData().realPools();
  if (real) return <RealPoolsPage {...real} />;
  const { source, data } = await pageData().pools();
  // Which ones the demo has money in says nothing about the real account
  const shown =
    (await accountInUse()) === "real" ? data.map((each) => ({ ...each, position: null })) : data;
  return <PoolsPage pools={shown} source={source} />;
}
