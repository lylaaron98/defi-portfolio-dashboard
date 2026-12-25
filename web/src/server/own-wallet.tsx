import { PageHead } from "@/components/page/page-head";
import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { NothingYet } from "@/features/demo/components/nothing-yet";
import { ExchangeAccounts } from "@/features/exchanges/components/exchange-accounts";
import { OwnWallet } from "@/features/wallet/components/own-wallet";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { accountInUse } from "@/server/account-in-use";
import { refusal } from "@/server/accounts";
import { onOwnComputer } from "@/server/real-prices";
import { Stack } from "@mantine/core";
import { headers } from "next/headers";

/** The demo's made-up wallet, or the owner's own balances, which only show on their own computer. */
export async function WalletForVisitor() {
  if ((await accountInUse()) === "demo") return <DashboardOverview />;
  if (onOwnComputer({ headers: await headers() }) && !(await refusal("owner"))) {
    return (
      <QueryProvider>
        <Stack gap="xl">
          <OwnWallet />
          <ExchangeAccounts />
        </Stack>
      </QueryProvider>
    );
  }
  return (
    <Stack gap="xl">
      <PageHead title="Wallet">What your public addresses hold.</PageHead>
      <NothingYet title="Nothing to show here">
        Your own balances only show when you run the app on your own computer, so a wallet address
        never reaches this site.
      </NothingYet>
    </Stack>
  );
}
