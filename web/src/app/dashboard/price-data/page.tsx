import { PriceDataPage } from "@/features/price-data/components/price-data-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Price data" };

export default async function PriceDataRoute() {
  const { source, data } = await pageData().priceData();
  return <PriceDataPage report={data} source={source} />;
}
