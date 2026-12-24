import { ROUTES } from "@/lib/constants/routes";
import { redirect } from "next/navigation";

/** Trades sit with the test run that made them. */
export default function TradesPage() {
  redirect(ROUTES.TRADING);
}
