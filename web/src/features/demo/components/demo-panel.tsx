"use client";

import { Panel } from "@/components/page/panel";
import { ResetDemo } from "./reset-demo";

export function DemoPanel({ order }: { order?: number }) {
  return (
    <Panel
      note="Demo has made-up money, holdings and tests that you can change freely. Real has only your own. The switch at the top of every page moves between them. Resetting puts the demo back to its starting values and never touches your real figures."
      order={order}
      title="Demo account"
    >
      <ResetDemo />
    </Panel>
  );
}
