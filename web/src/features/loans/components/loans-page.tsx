"use client";

import { Figures, Lines } from "@/components/page/figures";
import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { amount, cents, dollars, percent, signedPercent } from "@/lib/format";
import { Slider, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconCircleCheck } from "@tabler/icons-react";
import { useState } from "react";
import { type Loan, loanAt, roomToFall } from "../lib/loans";
import classes from "./loans-page.module.css";

/** Below this, a normal bad day could push the loan over its limit. */
const CLOSE = 1.25;

function describe(health: number) {
  if (health < 1) return { state: "danger", text: "Would be sold off", Icon: IconAlertTriangle };
  if (health < CLOSE)
    return { state: "close", text: "Close to the limit", Icon: IconAlertTriangle };
  return { state: "fine", text: "Within the limit", Icon: IconCircleCheck };
}

function LoanCard({ loan, change }: { loan: Loan; change: number }) {
  const { security, debt, limit, market } = loan;
  const { secured, health, soldAt } = loanAt(loan, change);
  const { state, text, Icon } = describe(health);
  const used = Math.min((1 / health) * 100, 100);

  return (
    <article className={classes.loan}>
      <div className={classes.head}>
        <h3>
          {debt.token} against {security.token}
        </h3>
        <span className={classes.quiet}>{market}</span>
      </div>
      <div className={classes.state} data-state={state}>
        <Icon aria-hidden size={18} />
        {text}
      </div>
      <div>
        <div
          aria-label={`${security.token} loan, how much of its limit is used`}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={Math.round(used)}
          className={classes.meter}
          role="meter"
        >
          <div data-state={state} style={{ width: `${used}%` }} />
        </div>
        <Text c="dimmed" mt={6} size="xs">
          {percent(used, 0)} of its limit used. It can owe up to {percent(limit * 100, 1)} of its
          security.
        </Text>
      </div>
      <Lines
        items={[
          { label: "Security", value: `${amount(security.amount)} ${security.token}` },
          { label: "Security is worth", value: dollars(secured) },
          { label: "Owed", value: `${amount(debt.amount)} ${debt.token}` },
          { label: "Health", value: health.toFixed(2) },
          { label: `Sold off if ${security.token} falls to`, value: dollars(soldAt) },
          {
            label: "Rates a year",
            value: `Earns ${percent(security.rate, 1)}, costs ${percent(debt.rate, 1)}`,
          },
        ]}
      />
    </article>
  );
}

export function LoansPage({ loans, source }: { loans: Loan[]; source: string | null }) {
  const [change, setChange] = useState(0);
  const now = loans.map((loan) => loanAt(loan));
  const add = (pick: (each: (typeof now)[number]) => number) =>
    cents(now.reduce((sum, each) => sum + pick(each), 0));
  const tightest = loans.length
    ? loans.reduce((least, loan) => (roomToFall(loan) < roomToFall(least) ? loan : least))
    : null;
  const over = loans.filter((loan) => loanAt(loan, change).health < 1).length;

  return (
    <Stack gap="xl">
      <PageHead source={source} title="Loans">
        What you’ve borrowed against your coins, and how far prices could fall before a lender sells
        them.
      </PageHead>

      <Panel title="All loans">
        <Figures
          items={[
            { label: "Security", value: dollars(add(({ secured }) => secured)) },
            { label: "Owed", value: dollars(add(({ owed }) => owed)) },
            {
              label: "Cost over a year",
              value: dollars(add(({ yearlyCost }) => yearlyCost)),
              note: "At these rates, less what the security earns",
            },
            {
              label: "Room to fall",
              value: tightest ? percent(roomToFall(tightest), 0) : "None",
              note: tightest ? `The ${tightest.security.token} loan is the tightest` : undefined,
            },
          ]}
        />
      </Panel>

      <Panel
        note="Move the slider to see what a change in coin prices would do to each loan."
        order={2}
        title="What if prices change?"
      >
        <div>
          <Text fw={700} mb="sm" role="status">
            {change === 0
              ? "At these prices"
              : `If coins ${change < 0 ? "fall" : "rise"} ${percent(Math.abs(change), 0)}`}
            {over ? `, ${over} of ${loans.length} would be sold off` : ", no loan is sold off"}
          </Text>
          <Slider
            className={classes.slider}
            label={(value) => signedPercent(value, 0)}
            marks={[-60, -30, 0, 30].map((value) => ({ value, label: signedPercent(value, 0) }))}
            max={30}
            mb="lg"
            min={-60}
            styles={{ bar: { display: "none" } }}
            onChange={setChange}
            thumbLabel="Change in coin prices, in percent"
            thumbSize={20}
            value={change}
          />
        </div>
        <div className={classes.loans}>
          {loans.map((loan) => (
            <LoanCard change={change} key={loan.id} loan={loan} />
          ))}
        </div>
      </Panel>
    </Stack>
  );
}
