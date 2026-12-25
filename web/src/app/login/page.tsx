import { LoginPage } from "@/features/accounts/components/login-page";
import { isPage } from "@/features/accounts/lib/access";
import { ROUTES } from "@/lib/constants/routes";
import { visitor } from "@/server/accounts";
import { redirect } from "next/navigation";

export const metadata = { title: "Sign in" };

export default async function LoginRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { state } = await visitor();
  if (state === "in" || state === "off") redirect(ROUTES.DASHBOARD);
  // Only the app's own pages, so a link can't send someone elsewhere after they sign in
  const { next } = await searchParams;
  return <LoginPage next={isPage(next) ? next : ROUTES.DASHBOARD} working={state === "out"} />;
}
