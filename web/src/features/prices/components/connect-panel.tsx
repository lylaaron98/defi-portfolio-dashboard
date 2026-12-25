"use client";

import { Panel } from "@/components/page/panel";
import { Anchor, Button, Group, List, Stack, Text, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { problemSchema } from "../lib/chart-data";
import { type Connection, type Outcome, OUTCOMES, sourceName } from "../lib/connection";

const ADDRESS = "/api/price-sign-in";
const connectedOn = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

type Said = { text: string; bad?: boolean };

/** Gives the answer, or throws with a reason worth showing. */
async function send(method: "POST" | "DELETE", body?: object): Promise<{ address?: string }> {
  const answer = await fetch(ADDRESS, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw new Error("Can’t reach the site. Check your connection and try again.");
  });
  const content: unknown = await answer.json().catch(() => null);
  if (answer.ok) return content as { address?: string };
  throw new Error(problemSchema.safeParse(content).data?.problem ?? "That didn’t work. Try again.");
}

interface ConnectPanelProps {
  connection: Connection;
  outcome: Outcome | null;
  order: number;
}

/** Where an admin approves reading prices on the live site, from a phone or a computer. */
export function ConnectPanel({ connection, outcome, order }: ConnectPanelProps) {
  const name = sourceName(connection.source);
  const [since, setSince] = useState(connection.since);
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [approveAt, setApproveAt] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(
    outcome && { text: OUTCOMES[outcome], bad: outcome !== "connected" },
  );

  const during = async (work: () => Promise<void>) => {
    setBusy(true);
    setSaid(null);
    try {
      await work();
    } catch (error) {
      setSaid({ text: (error as Error).message, bad: true });
    }
    setBusy(false);
  };

  const connect = () =>
    during(async () => {
      const { address } = await send("POST", { step: "start", way: "return" });
      if (address) window.location.assign(address);
    });
  const prepareCopy = () =>
    during(async () => {
      const { address } = await send("POST", { step: "start", way: "copy" });
      setApproveAt(address ?? null);
    });
  const finish = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const address = String(new FormData(event.currentTarget).get("address"));
    void during(async () => {
      await send("POST", { step: "finish", address });
      setSince(Date.now());
      setCopying(false);
      setApproveAt(null);
      setSaid({ text: OUTCOMES.connected });
    });
  };
  const disconnect = () =>
    during(async () => {
      await send("DELETE");
      setSince(null);
      setSaid({ text: "Disconnected. Markets and Options show samples again." });
    });

  return (
    <Panel
      note={`Shows real prices on Markets and Options, and your watchlists, to you alone. You approve it on ${name}’s own page, so this app never sees your password. It can’t trade.`}
      order={order}
      title="Live prices"
    >
      <Stack gap="md">
        <Text size="sm">
          {since
            ? `${name} has been connected since ${connectedOn.format(since)}. It asks you to approve again after about 14 days.`
            : `Sign in to ${name}, then tick only the permission to read quotes (quote:read). Leave trading unticked.`}
        </Text>
        <Group gap="sm">
          <Button loading={busy} onClick={connect} radius="xl" variant="light">
            {since ? "Connect again" : `Connect ${name}`}
          </Button>
          {since ? (
            <Button color="gray" disabled={busy} onClick={disconnect} radius="xl" variant="subtle">
              Disconnect
            </Button>
          ) : null}
        </Group>
        <Text c={said?.bad ? "var(--app-loss)" : undefined} role="status" size="sm">
          {said?.text}
        </Text>
        {copying ? (
          <form onSubmit={finish}>
            <Stack gap="sm">
              <List size="sm" spacing={4} style={{ listStyleType: "decimal" }} type="ordered">
                <List.Item>
                  {approveAt ? (
                    <Anchor href={approveAt} inherit rel="noreferrer" target="_blank">
                      Open {name}’s page
                    </Anchor>
                  ) : (
                    "Getting the page ready"
                  )}
                  , and approve reading quotes.
                </List.Item>
                <List.Item>
                  Your browser then shows a page that can’t open. That’s expected. Copy its whole
                  address, starting with http://localhost.
                </List.Item>
                <List.Item>Paste it here within five minutes.</List.Item>
              </List>
              <TextInput
                autoComplete="off"
                label="The address you copied"
                name="address"
                radius="md"
                required
                withAsterisk={false}
              />
              <Group>
                <Button
                  disabled={!approveAt}
                  loading={busy}
                  radius="xl"
                  type="submit"
                  variant="light"
                >
                  Finish
                </Button>
              </Group>
            </Stack>
          </form>
        ) : (
          <Group>
            <Button
              color="gray"
              disabled={busy}
              onClick={() => {
                setCopying(true);
                void prepareCopy();
              }}
              radius="xl"
              size="xs"
              variant="subtle"
            >
              {name} didn’t bring me back
            </Button>
          </Group>
        )}
      </Stack>
    </Panel>
  );
}
