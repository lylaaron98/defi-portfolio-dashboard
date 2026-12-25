import { FuturesPage } from "@/features/futures/components/futures-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Futures" };

export default async function FuturesRoute() {
  await guardPage(ROUTES.FUTURES);
  const { source, data } = await pageData().futures();
  return <FuturesPage markets={data} source={source} />;
}
