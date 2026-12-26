"use client";

import { PageHead } from "@/components/page/page-head";
import { Panel } from "@/components/page/panel";
import { SubPages } from "@/components/page/sub-pages";
import { NothingYet } from "@/features/demo/components/nothing-yet";
import { sourceName } from "@/features/prices/lib/connection";
import { ROUTES } from "@/lib/constants/routes";
import { Alert, Button, Group, Skeleton, Stack, Text } from "@mantine/core";
import { IconArrowLeft, IconPlus } from "@tabler/icons-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Board } from "../lib/board";
import { changeDemo, demoBoard, demoMonitors } from "../lib/demo";
import { type Order, UNREADABLE } from "../lib/saved";
import { AlertsTab } from "./alerts-tab";
import { MonitorForm } from "./monitor-form";
import { MonitorsTab } from "./monitors-tab";
import classes from "./signals.module.css";
import { useSignals } from "./signals-provider";

const NEW = "new";
/** Which monitor the address asks to add or change. */
const addressOf = (monitor: string | null, tab?: string) => {
  const asked = new URLSearchParams({
    ...(tab ? { tab } : {}),
    ...(monitor ? { monitor } : {}),
  }).toString();
  return asked ? `${ROUTES.SIGNALS}?${asked}` : ROUTES.SIGNALS;
};
const go = (address: string) => {
  window.history.pushState(null, "", address);
  document.documentElement.scrollTop = 0;
};

function useDemoBoard(demo: boolean): Board | null {
  const saved = demoMonitors.use();
  return useMemo(() => (demo ? { ...demoBoard(saved), change: changeDemo } : null), [demo, saved]);
}

function Checking({ moving }: { moving: boolean }) {
  return (
    <span className={classes.checking} data-moving={moving || undefined} role="status">
      <span aria-hidden className={classes.light} />
      {moving ? "Checking every 3 seconds" : "Waiting for trades"}
    </span>
  );
}

function Monitors({ board, demo, moving }: { board: Board; demo: boolean; moving: boolean }) {
  const asked = useSearchParams();
  const id = asked.get("monitor");
  const tab = asked.get("tab") ?? undefined;
  const [failed, setFailed] = useState<string | null>(null);
  const act = async (order: Order) => setFailed(await board.change(order));
  const picked = board.rows.find(({ monitor }) => monitor.id === id)?.monitor ?? null;

  if (id === NEW || picked) {
    const back = () => go(addressOf(null, "monitors"));
    return (
      <Stack gap="lg">
        <Button
          leftSection={<IconArrowLeft aria-hidden size={16} />}
          onClick={() => go(addressOf(null, tab))}
          px="xs"
          radius="xl"
          style={{ alignSelf: "flex-start" }}
          variant="subtle"
        >
          Signals
        </Button>
        <PageHead
          source={demo ? null : undefined}
          title={picked ? "Change monitor" : "New monitor"}
        >
          Say what to watch for, and see how often it would have alerted.
        </PageHead>
        <MonitorForm change={board.change} demo={demo} key={id} monitor={picked} onDone={back} />
      </Stack>
    );
  }

  const add = (
    <Button
      leftSection={<IconPlus aria-hidden size={16} />}
      onClick={() => go(addressOf(NEW, tab))}
      radius="xl"
    >
      New monitor
    </Button>
  );
  return (
    <Stack gap="xl">
      <PageHead
        madeUp="Every price and alert here is made up, and nothing is checked live. Your own monitors only run in Real."
        source={demo ? null : undefined}
        title="Signals"
        tools={
          <Group gap="md">
            {demo ? null : <Checking moving={moving} />}
            {add}
          </Group>
        }
      >
        {demo
          ? "Watches prices for you, and tells you when something changes."
          : "Watches prices for you, and tells you when something changes. It only checks while PulseFi is open on your screen."}
      </PageHead>
      {failed ? (
        <Alert
          color="red"
          onClose={() => setFailed(null)}
          radius="lg"
          role="alert"
          title="That didn’t work"
          withCloseButton
        >
          {failed}
        </Alert>
      ) : null}
      {board.rows.length ? (
        <SubPages
          label="Signals"
          page={ROUTES.SIGNALS}
          parts={{
            alerts: <AlertsTab act={act} board={board} />,
            monitors: (
              <MonitorsTab
                act={act}
                board={board}
                madeUp={demo}
                onEdit={(monitor) => go(addressOf(monitor, "monitors"))}
              />
            ),
          }}
        />
      ) : (
        <Panel title="No monitors yet">
          <Text maw={620} size="sm">
            Add one to be told when a price crosses a limit, moves a lot, reaches a level such as
            VWAP, or gives a signal from one of the chart’s strategies.
          </Text>
        </Panel>
      )}
    </Stack>
  );
}

/** Happens after the secret they were locked with was changed. It can't be undone, so it asks twice. */
function StartAgain({ onSure }: { onSure: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <Button
      color="red"
      onClick={() => (sure ? onSure() : setSure(true))}
      radius="xl"
      size="xs"
      variant="light"
    >
      {sure ? "Yes, remove them all" : "Remove them and start again"}
    </Button>
  );
}

/** `connect` is a source this visitor could get live prices from, and hasn't connected yet. */
export function SignalsPage({
  account,
  connect = null,
}: {
  account: "demo" | "real";
  connect?: string | null;
}) {
  const demo = useDemoBoard(account === "demo");
  const signals = useSignals();
  if (demo) return <Monitors board={demo} demo moving={false} />;

  const head = (
    <PageHead title="Signals">
      Watches prices for you, and tells you when something changes. It only checks while PulseFi is
      open on your screen.
    </PageHead>
  );
  if (!signals) {
    return (
      <Stack gap="xl">
        {head}
        {connect ? (
          <Panel title="Connect your live prices first">
            <Text maw={620} size="sm">
              Monitors check live prices from your own {sourceName(connect)} account. Nobody else
              sees them.
            </Text>
            <Button
              component={Link}
              href={ROUTES.SETTINGS}
              radius="xl"
              style={{ alignSelf: "flex-start" }}
              variant="light"
            >
              Connect {sourceName(connect)}
            </Button>
          </Panel>
        ) : (
          <NothingYet title="Monitors need live prices">
            They work on the live site, for an admin who has connected a source of live prices in
            Settings.
          </NothingYet>
        )}
      </Stack>
    );
  }
  const { board, problem, again, startAgain, stopped, lost, moving } = signals;
  if (!board) {
    return (
      <Stack gap="xl">
        {head}
        {problem ? (
          <Alert color="red" radius="lg" role="alert" title="Your monitors can’t be shown">
            <Stack align="flex-start" gap="sm">
              {problem} Nothing is being checked.
              <Button onClick={again} radius="xl" size="xs" variant="light">
                Try again
              </Button>
              {problem === UNREADABLE ? <StartAgain onSure={startAgain} /> : null}
            </Stack>
          </Alert>
        ) : (
          <Skeleton height={320} radius="lg" />
        )}
      </Stack>
    );
  }
  return (
    <Stack gap="lg">
      {stopped ? (
        <Alert color="red" radius="lg" role="alert" title="Nothing is being checked right now">
          {stopped} It tries again every 30 seconds.
        </Alert>
      ) : null}
      {lost ? (
        <Alert color="red" radius="lg" role="alert" title="The latest changes aren’t saved yet">
          {lost} It tries again by itself, as long as this page stays open.
        </Alert>
      ) : null}
      <Monitors board={board} demo={false} moving={moving} />
    </Stack>
  );
}
