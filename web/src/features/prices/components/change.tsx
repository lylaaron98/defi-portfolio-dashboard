import { Code, Text } from "@mantine/core";
import { percent } from "../lib/chart-data";

export function Change({ from, to, since }: { from: number; to: number; since: string }) {
  const { change, text } = percent(from, to);
  return (
    <Text size="sm">
      <Text
        c={change > 0 ? "var(--app-gain)" : change < 0 ? "var(--app-loss)" : undefined}
        fw={600}
        span
      >
        {text}
      </Text>{" "}
      <Text c="dimmed" span>
        {since}
      </Text>
    </Text>
  );
}

/** A message from the engine, with its commands set apart. */
export function Problem({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((part, index) =>
        index % 2 ? (
          <Code key={index} style={{ whiteSpace: "nowrap" }}>
            {part}
          </Code>
        ) : (
          part
        ),
      )}
    </>
  );
}
