import { LoansPage } from "@/features/loans/components/loans-page";
import { pageData } from "@/server/page-data";

export const metadata = { title: "Loans" };

export default async function LoansRoute() {
  const { source, data } = await pageData().loans();
  return <LoansPage loans={data} source={source} />;
}
