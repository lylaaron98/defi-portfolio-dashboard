import { SignalsPage } from "@/features/signals/components/signals-page";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";
import { priceConnection } from "@/server/site-prices";
import { headers } from "next/headers";

export const metadata = { title: "Signals" };

export default async function SignalsRoute() {
  await guardPage(ROUTES.SIGNALS);
  if ((await accountInUse()) === "demo") {
    return (
      <QueryProvider>
        <SignalsPage account="demo" />
      </QueryProvider>
    );
  }
  const connection = await priceConnection({ headers: await headers() });
  // Only for trying a new monitor on past prices
  return (
    <QueryProvider>
      <SignalsPage account="real" connect={connection?.since === null ? connection.source : null} />
    </QueryProvider>
  );
}
