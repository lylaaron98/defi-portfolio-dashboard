import { NewsPage } from "@/features/news/components/news-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "News" };

export default async function NewsRoute() {
  await guardPage(ROUTES.NEWS);
  const { source, data } = await pageData().news();
  return <NewsPage news={data} source={source} />;
}
