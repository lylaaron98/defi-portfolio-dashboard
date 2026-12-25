import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { ExchangeAccounts } from "@/features/exchanges/components/exchange-accounts";
import { OwnWallet } from "@/features/wallet/components/own-wallet";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { refusal } from "@/server/accounts";
import { onOwnComputer } from "@/server/real-prices";
import { Stack, Text } from "@mantine/core";
import { headers } from "next/headers";

/** The owner's own balances on their own computer, and marked samples anywhere else. */
export async function WalletForVisitor() {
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
    <DashboardOverview>
      <Text c="dimmed" size="sm">
        Real balances only show when the owner runs the app on their own computer, so a wallet
        address never reaches this site.
      </Text>
    </DashboardOverview>
  );
}
