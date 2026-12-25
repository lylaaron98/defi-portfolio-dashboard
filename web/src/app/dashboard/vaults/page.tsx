import { VaultsPage } from "@/features/vaults/components/vaults-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Vaults" };

export default async function VaultsRoute() {
  await guardPage(ROUTES.VAULTS);
  const { source, data } = await pageData().vaults();
  return <VaultsPage vaults={data} source={source} />;
}
