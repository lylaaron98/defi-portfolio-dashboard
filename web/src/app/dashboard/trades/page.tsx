import { ROUTES } from "@/lib/constants/routes";
import { redirect } from "next/navigation";
import { guardPage } from "@/server/accounts";

/** Trades sit with the test run that made them. */
export default async function TradesPage() {
  await guardPage(ROUTES.TRADES);
  redirect(ROUTES.TRADING);
}
