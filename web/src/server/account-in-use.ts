import { type AccountInUse, pickedIn } from "@/features/demo/lib/account";
import { onOwnComputer } from "@/server/real-prices";
import { headers } from "next/headers";

/**
 * Which account to draw. This is about what to show, never about who may see it: real figures still
 * ask `guardPage` and `real-prices.ts` first. Until one is picked, it's the demo, except on the
 * owner's computer.
 */
export async function accountInUse(): Promise<AccountInUse> {
  const asked = await headers();
  return pickedIn(asked.get("cookie")) ?? (onOwnComputer({ headers: asked }) ? "real" : "demo");
}
