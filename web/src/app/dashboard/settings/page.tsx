import { SettingsPage } from "@/features/settings/components/settings-page";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Settings" };

export default async function SettingsRoute() {
  const account = await guardPage(ROUTES.SETTINGS);
  return <SettingsPage signedIn={account !== null} />;
}
