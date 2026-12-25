import { LoansPage } from "@/features/loans/components/loans-page";
import { NothingYet } from "@/features/demo/components/nothing-yet";
import { PageHead } from "@/components/page/page-head";
import { Stack } from "@mantine/core";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { accountInUse } from "@/server/account-in-use";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Loans" };

export default async function LoansRoute() {
  await guardPage(ROUTES.LOANS);
  if ((await accountInUse()) === "real") {
    return (
      <Stack gap="xl">
        <PageHead title="Loans">
          What you’ve borrowed against your coins, and how far prices could fall before a lender
          sells them.
        </PageHead>
        <NothingYet title="No loans here yet">
          The app can’t read your loans from a lender yet. The demo shows how this page works.
        </NothingYet>
      </Stack>
    );
  }
  const { source, data } = await pageData().loans();
  return <LoansPage loans={data} source={source} />;
}
