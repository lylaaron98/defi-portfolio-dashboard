"use client";

import { PageHead } from "@/components/page/page-head";
import { SubPages } from "@/components/page/sub-pages";
import { ROUTES } from "@/lib/constants/routes";
import { tabAddress } from "@/lib/constants/tabs";
import { Alert, Stack } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import type { PriceDataReport } from "../lib/stored";
import { CoveragePanel } from "./coverage-panel";
import { EVERYTHING, FindingsPanel } from "./findings-panel";
import { StoredPanels } from "./stored-panels";

interface PriceDataPageProps {
  report: PriceDataReport;
  source: string | null;
}

export function PriceDataPage({ report, source }: PriceDataPageProps) {
  const { coverage, gaps, odd, problem } = report;
  const [which, setWhich] = useState(EVERYTHING);
  const shared = { coverage, which, onWhich: setWhich };

  const showGaps = (id: string) => {
    setWhich(id);
    window.history.pushState(null, "", tabAddress(ROUTES.PRICE_DATA, "gaps"));
  };

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Price data">
        What has been downloaded, what’s missing from it, and which prices look odd.
      </PageHead>
      {problem ? (
        <Alert icon={<IconAlertTriangle />} title="Price data can’t be shown" variant="light">
          {problem}
        </Alert>
      ) : (
        <SubPages
          label="Price data"
          page={ROUTES.PRICE_DATA}
          parts={{
            coverage: <CoveragePanel onGaps={showGaps} report={report} />,
            gaps: (
              <FindingsPanel
                {...shared}
                empty="No gaps found."
                found={gaps}
                note="Missing minutes in the latest 30 days, in New York time, or UTC for crypto and pools. A quiet minute isn’t a fault. Shares also go quiet early and late, which isn’t listed."
                time="Missing"
                title="Gaps"
              />
            ),
            odd: (
              <FindingsPanel
                {...shared}
                empty="No odd prices found."
                found={odd}
                note="Prices from the latest 30 days that can’t be right, or are worth a look. Real markets jump too, so tests only skip a day when a price can’t be right."
                time="When"
                title="Odd prices"
              />
            ),
            stored: <StoredPanels coverage={coverage} />,
          }}
        />
      )}
    </Stack>
  );
}
