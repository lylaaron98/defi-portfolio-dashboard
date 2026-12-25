import { PricesPage } from "@/features/prices/components/prices-page";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export default async function MarketsPage() {
  await guardPage(ROUTES.MARKETS);
  return <PricesPage />;
}
