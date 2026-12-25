"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import type { Check } from "../lib/types";

/** When each publisher was last asked, on the live site. */
export function ChecksPanel({ checks }: { checks: Check[] }) {
  return (
    <Panel note="Checked while this page is open. New York time." title="Where it comes from">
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
