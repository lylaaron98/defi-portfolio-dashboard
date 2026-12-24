import { SwapPage } from "@/features/pools/components/swap-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Swap" };

export default async function SwapRoute() {
  const { source, data } = await pageData().pools();
  return <SwapPage pools={data} source={source} />;
}
