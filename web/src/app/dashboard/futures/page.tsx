import { FuturesPage } from "@/features/futures/components/futures-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Futures" };

export default async function FuturesRoute() {
  const { source, data } = await pageData().futures();
  return <FuturesPage markets={data} source={source} />;
}
