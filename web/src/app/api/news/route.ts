import { refusal } from "@/server/accounts";
import { pageData } from "@/server/page-data";

/** What the News page shows, so an open one can look again without the whole page being drawn. */
export async function GET() {
  const refused = await refusal("markets");
  if (refused) return refused;
  return Response.json(await pageData().news(), { headers: { "Cache-Control": "no-store" } });
}
