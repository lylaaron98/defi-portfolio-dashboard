"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import type { Check } from "../lib/types";
import { useRefresh } from "../lib/use-refresh";

/** When each publisher was last asked, on the live site. */
export function ChecksPanel({ checks }: { checks: Check[] }) {
  useRefresh(60_000);
  return (
    <Panel
      note="Checked while this page is open. New York time."
      order={3}
      title="Where it comes from"
    >
      <DataTable<Check>
        columns={[
          { name: "From", show: ({ name }) => name, sub: ({ problem }) => problem },
          { name: "Last checked", number: true, show: ({ checked }) => checked ?? "Not yet" },
        ]}
        empty="No publisher is set up."
        id={({ name }) => name}
        label="When each publisher was last checked"
        rows={checks}
      />
    </Panel>
  );
}
