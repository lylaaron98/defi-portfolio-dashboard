import { NewsPage } from "@/features/news/components/news-page";
import { pageData } from "@/server/page-data";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";
import { priceConnection } from "@/server/site-prices";
import { headers } from "next/headers";

export const metadata = { title: "News" };

export default async function NewsRoute() {
  await guardPage(ROUTES.NEWS);
  const [{ source, data }, connection] = await Promise.all([
    pageData().news(),
    // Only earnings dates need it, so the news shows without it
    priceConnection({ headers: await headers() }).catch(() => null),
  ]);
  return (
    <QueryProvider>
      <NewsPage connection={connection} news={data} source={source} />
    </QueryProvider>
  );
}
