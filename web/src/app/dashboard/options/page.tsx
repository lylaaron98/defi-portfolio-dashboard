import { OptionsPage } from "@/features/options/components/options-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Options" };

export default async function OptionsRoute() {
  await guardPage(ROUTES.OPTIONS);
  const { source, data } = await pageData().options();
  return <OptionsPage chains={data} source={source} />;
}
