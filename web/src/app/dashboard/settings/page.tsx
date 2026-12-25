import { isOutcome } from "@/features/prices/lib/connection";
import { SettingsPage } from "@/features/settings/components/settings-page";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";
import { priceConnection } from "@/server/site-prices";
import { headers } from "next/headers";

export const metadata = { title: "Settings" };

interface SettingsRouteProps {
  searchParams: Promise<{ prices?: string | string[] }>;
}

export default async function SettingsRoute({ searchParams }: SettingsRouteProps) {
  const account = await guardPage(ROUTES.SETTINGS);
  const connection = await priceConnection({ headers: await headers() });
  const { prices } = await searchParams;
  return (
    <SettingsPage
      connection={connection}
      outcome={isOutcome(prices) ? prices : null}
      signedIn={account !== null}
    />
  );
}
