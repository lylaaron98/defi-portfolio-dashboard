"use client";

import { CURRENCIES, FEE, TOKENS } from "@/features/dashboard/lib/sample-wallet";
import { Button, Group, NumberInput, Paper, Select, Stack, Text } from "@mantine/core";
import { IconArrowsExchange } from "@tabler/icons-react";
import { useState } from "react";

const COINS = ["ETH", "BTC", "SOL"];
const number = (value: number, digits: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: digits });

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <Group justify="space-between">
      <Text c="dimmed" size="sm">
        {label}
      </Text>
      <Text c={accent ? "orange.4" : undefined} fw={accent ? 700 : 600} size="sm">
        {value}
      </Text>
    </Group>
  );
}

/** Works out what an exchange would come to at the sample prices. It can't buy or sell. */
export function ExchangeForm() {
  const [side, setSide] = useState("Buy");
  const [amount, setAmount] = useState<number | string>(100);
  const [money, setMoney] = useState("USD");
  const [coin, setCoin] = useState("ETH");
  const [pressed, setPressed] = useState(false);

  const buying = side === "Buy";
  const price = TOKENS[coin].price / CURRENCIES[money];
  const fee = FEE / CURRENCIES[money];
  const paid = Number(amount) || 0;
  const result = Math.max(buying ? (paid - fee) / price : paid * price - fee, 0);

  const moneyField = { data: Object.keys(CURRENCIES), value: money, onChange: setMoney };
  const coinField = { data: COINS, value: coin, onChange: setCoin };
  const from = buying ? moneyField : coinField;
  const to = buying ? coinField : moneyField;

  return (
    <Paper
      className="glass-panel card-hover-lift"
      h="100%"
      p="lg"
      radius="xl"
      style={{
        background: "linear-gradient(180deg, rgba(255,153,20,0.08), rgba(255,255,255,0.02))",
        border: "1px solid rgba(255,255,255,0.05)",
      }}
    >
      <Stack gap="lg" h="100%">
        <Group justify="space-between">
          <Text component="h2" fw={700} size="lg">
            Exchange
          </Text>
          <Select
            allowDeselect={false}
            aria-label="Buy or sell"
            data={["Buy", "Sell"]}
            onChange={(value) => {
              if (value) setSide(value);
              setPressed(false);
            }}
            radius="xl"
            size="xs"
            styles={{ input: { width: 92 } }}
            value={side}
          />
        </Group>

        <Stack gap="md">
          <NumberInput
            allowNegative={false}
            autoComplete="off"
            hideControls
            label="Amount"
            name="amount"
            onChange={setAmount}
            radius="xl"
            size="lg"
            thousandSeparator=","
            value={amount}
          />
          <Group grow>
            <Select
              allowDeselect={false}
              data={from.data}
              label="From"
              onChange={(value) => value && from.onChange(value)}
              radius="xl"
              value={from.value}
            />
            <Select
              allowDeselect={false}
              data={to.data}
              label="To"
              onChange={(value) => value && to.onChange(value)}
              radius="xl"
              value={to.value}
            />
          </Group>
        </Stack>

        <Paper
          p="md"
          radius="xl"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.05)",
          }}
        >
          <Stack gap={6}>
            <Row label={`1 ${coin}`} value={`${number(price, 2)} ${money}`} />
            <Row accent label="Total fees" value={`$${FEE}`} />
            <Row
              label="You’d get"
              value={buying ? `${number(result, 5)} ${coin}` : `${number(result, 2)} ${money}`}
            />
          </Stack>
        </Paper>

        <Stack gap="xs">
          <Button
            color="orange"
            leftSection={<IconArrowsExchange size={16} />}
            onClick={() => setPressed(true)}
            radius="xl"
            size="md"
            variant="filled"
          >
            {side}
          </Button>
          <Text c={pressed ? "orange.4" : "dimmed"} role="status" size="xs" ta="center">
            {pressed
              ? `Nothing was ${buying ? "bought" : "sold"}. This app doesn’t trade.`
              : "Sample form. It can’t buy or sell."}
          </Text>
        </Stack>
      </Stack>
    </Paper>
  );
}
