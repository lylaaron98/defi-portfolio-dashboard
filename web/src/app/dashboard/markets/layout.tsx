import { QueryProvider } from "@/lib/query/QueryProvider";
import type { ReactNode } from "react";

/** Only this page fetches while it's open, so only this page carries the code for it. */
export default function MarketsLayout({ children }: { children: ReactNode }) {
  return <QueryProvider>{children}</QueryProvider>;
}
