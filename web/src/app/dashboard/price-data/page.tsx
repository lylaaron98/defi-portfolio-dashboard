import { PriceDataPage } from "@/features/price-data/components/price-data-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Price data" };

export default async function PriceDataRoute() {
  await guardPage(ROUTES.PRICE_DATA);
  const { source, data } = await pageData().priceData();
  return <PriceDataPage report={data} source={source} />;
}
