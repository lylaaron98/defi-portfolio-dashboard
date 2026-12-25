"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { Channel, Collector } from "../lib/types";
import classes from "./news-page.module.css";

const REFRESH = 15_000;

/** How each publisher is doing, and how fast its news really arrives. */
export function CollectorPanel({ collector }: { collector: Collector }) {
  const { alerts, channels, running } = collector;
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH);
    return () => clearInterval(timer);
  }, [router]);

  return (
    <Panel
      note="The wait from a release coming out to the app having it. Only counts news that came while the collector was running."
      order={3}
      title="How fast it arrives"
    >
      <p className={classes.state} role="status">
        {running
          ? "The collector is running."
          : "The collector isn’t running, so nothing new will show. Start it with npm run news."}{" "}
        {alerts === "on"
          ? "Phone alerts are on."
          : alerts === "off"
            ? "Phone alerts aren’t set up."
            : alerts}
      </p>
      <DataTable<Channel>
        columns={[
          {
            name: "From",
            show: ({ name }) => name,
            sub: ({ checked, problem }) =>
              problem ?? (checked ? `Checked ${checked}, New York time` : "Not checked yet"),
          },
          { name: "Usually", number: true, show: ({ usual }) => usual ?? "Not known yet" },
          { name: "Slowest", number: true, show: ({ slowest }) => slowest ?? "Not known yet" },
        ]}
        empty="No publisher has been checked yet."
        id={({ name }) => name}
        label="How fast each publisher's news arrives"
        rows={channels}
      />
    </Panel>
  );
}
