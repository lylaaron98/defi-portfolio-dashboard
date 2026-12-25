import { SwapPage } from "@/features/pools/components/swap-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Swap" };

export default async function SwapRoute() {
  await guardPage(ROUTES.SWAP);
  const { source, data } = await pageData().pools();
  return <SwapPage pools={data} source={source} />;
}
