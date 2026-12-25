import { LiveOptions } from "@/features/options/components/live-options";
import { OptionsPage } from "@/features/options/components/options-page";
import { pageData } from "@/server/page-data";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";
import { priceConnection } from "@/server/site-prices";
import { headers } from "next/headers";

export const metadata = { title: "Options" };

export default async function OptionsRoute() {
  await guardPage(ROUTES.OPTIONS);
  // An admin who has connected a source sees its options, and never samples in their place
  const connection = await priceConnection({ headers: await headers() });
  if (connection?.since) {
    return (
      <QueryProvider>
        <LiveOptions source={connection.source} />
      </QueryProvider>
    );
  }
  const { source, data } = await pageData().options();
  return <OptionsPage chains={data} source={source} />;
}
