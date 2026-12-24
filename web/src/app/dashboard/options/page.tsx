import { OptionsPage } from "@/features/options/components/options-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Options" };

export default async function OptionsRoute() {
  const { source, data } = await pageData().options();
  return <OptionsPage chains={data} source={source} />;
}
