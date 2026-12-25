import { PricesPage } from "@/features/prices/components/prices-page";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";
import { priceConnection } from "@/server/site-prices";
import { headers } from "next/headers";

export default async function MarketsPage() {
  await guardPage(ROUTES.MARKETS);
  const connection = await priceConnection({ headers: await headers() });
  return <PricesPage connect={connection?.since === null ? connection.source : null} />;
}
