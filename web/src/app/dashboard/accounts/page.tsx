import { AccountsPage } from "@/features/accounts/components/accounts-page";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";
import { listAccounts } from "@/server/accounts/list-accounts";

export const metadata = { title: "Accounts" };

export default async function AccountsRoute() {
  const account = await guardPage(ROUTES.ACCOUNTS);
  return <AccountsPage people={await listAccounts()} self={account?.id ?? ""} />;
}
