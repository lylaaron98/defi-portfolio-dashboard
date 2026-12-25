// src/app/(dashboard)/layout.tsx
// Dashboard layout: sidebar, top navbar, content container.
// Modular for future feature expansion (wallet, i18n, etc.)
import React from "react";
import { visitor } from "@/server/accounts";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { state, account } = await visitor();
  // The page itself sends these visitors to sign in
  if (state === "out" || state === "broken") return children;
  return <DashboardShell account={account}>{children}</DashboardShell>;
}
