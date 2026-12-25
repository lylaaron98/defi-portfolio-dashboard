import { VaultsPage } from "@/features/vaults/components/vaults-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Vaults" };

export default async function VaultsRoute() {
  await guardPage(ROUTES.VAULTS);
  const { source, data } = await pageData().vaults();
  // Which ones the demo has money in says nothing about the real account
  const shown =
    (await accountInUse()) === "real" ? data.map((each) => ({ ...each, deposit: null })) : data;
  return <VaultsPage vaults={shown} source={source} />;
}
