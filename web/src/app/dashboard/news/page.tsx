import { NewsPage } from "@/features/news/components/news-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "News" };

export default async function NewsRoute() {
  const { source, data } = await pageData().news();
  return <NewsPage news={data} source={source} />;
}
