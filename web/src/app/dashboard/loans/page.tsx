import { LoansPage } from "@/features/loans/components/loans-page";
import { pageData } from "@/server/page-data";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export const metadata = { title: "Loans" };

export default async function LoansRoute() {
  await guardPage(ROUTES.LOANS);
  const { source, data } = await pageData().loans();
  return <LoansPage loans={data} source={source} />;
}
