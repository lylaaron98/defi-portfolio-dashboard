import { VaultsPage } from "@/features/vaults/components/vaults-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Vaults" };

export default async function VaultsRoute() {
  const { source, data } = await pageData().vaults();
  return <VaultsPage vaults={data} source={source} />;
}
