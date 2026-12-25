// src/app/(dashboard)/layout.tsx
// Dashboard layout: sidebar, top navbar, content container.
// Modular for future feature expansion (i18n, etc.)
import React from "react";
import { visitor } from "@/server/accounts";
import { accountInUse } from "@/server/account-in-use";
import { priceConnection } from "@/server/site-prices";
import { headers } from "next/headers";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { state, account } = await visitor();
  // The page itself sends these visitors to sign in
  if (state === "out" || state === "broken") return children;
  const [inUse, connection] = await Promise.all([
    accountInUse(),
    // Without an answer the bar asks for itself, and says so if that fails too
    priceConnection({ headers: await headers() }).catch(() => null),
  ]);
  return (
    <DashboardShell account={account} connected={Boolean(connection?.since)} inUse={inUse}>
      {children}
    </DashboardShell>
  );
}
