import { SYMBOLS } from "@/features/prices/lib/chart-data";
import { ReplayPage } from "@/features/replay/components/replay-page";
import { pageData } from "@/server/page-data";
import { z } from "zod";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Replay" };

// An address with anything else in it opens the latest day
const askedSchema = z.object({
  symbol: z.enum(SYMBOLS).catch("QQQ"),
  day: z.string().optional().catch(undefined),
});

export default async function ReplayRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardPage(ROUTES.REPLAY);
  const { symbol, day } = askedSchema.parse(await searchParams);
  const { source, data } = await pageData().session(symbol, day);
  return <ReplayPage demo={(await accountInUse()) === "demo"} session={data} source={source} />;
}
