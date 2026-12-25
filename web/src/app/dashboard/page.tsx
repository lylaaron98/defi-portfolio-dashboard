import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";

export default async function DashboardPage() {
  await guardPage(ROUTES.DASHBOARD);
  return <DashboardOverview />;
}
