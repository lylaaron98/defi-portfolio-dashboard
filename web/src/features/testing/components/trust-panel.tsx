import { type Column, DataTable } from "@/components/page/data-table";
import { type Figure, Figures } from "@/components/page/figures";
import { Panel } from "@/components/page/panel";
import { signedDollars, toneOf } from "@/lib/format";
import { Stack, Text } from "@mantine/core";
import { aboutDollars, barNote, counted, type Trust, VERDICTS } from "../lib/trust";

interface TrustPanelProps {
  trust: Trust;
  /** What each run made, in the same order as the bars. */
  runs: { name: string; profit: number | null }[];
}

function figures(trust: Trust, index: number, profit: number | null): Figure[] {
  const bar = trust.bars[index];
  if (!bar || profit === null) return [];
  return [
    { label: "It made", value: signedDollars(profit), note: "After costs", tone: toneOf(profit) },
    { label: "It needs", value: aboutDollars(bar.needed), note: barNote(trust) },
    ...(trust.tries > 1
      ? [
          {
            label: "As the only try",
            value: aboutDollars(bar.alone),
            note: "What it would have needed",
          },
          {
            label: "Best by luck alone",
            value: aboutDollars(bar.luck),
            note: "From that many tries with no skill",
          },
        ]
      : []),
  ];
}

/** Whether a result stands out from luck, given how many versions were tried to get there. */
export function TrustPanel({ trust, runs }: TrustPanelProps) {
  const { name, why } = VERDICTS[trust.verdict];
  const found = runs.map((run, index) => ({
    ...run,
    figures: figures(trust, index, run.profit),
  }));
  const [first] = found;
  const both = found.length > 1 && found.every(({ figures: each }) => each.length);
  return (
    <Panel
      note="The more versions you try, the likelier one does well by luck. So each new one raises what every result here has to make."
      order={3}
      title="How far to trust it"
    >
      <Stack gap={4}>
        <Text fw={600} size="xl">
          {name}
        </Text>
        <Text maw={640} size="sm" style={{ textWrap: "pretty" }}>
          {why} {counted(trust)}
          {found.length > 1 ? " It goes by the worse of the two gaps." : ""}
        </Text>
      </Stack>
      {both ? (
        <DataTable<Figure>
          columns={[
            { name: "Estimate", show: ({ label }) => label, sub: ({ note }) => note ?? "" },
            ...found.map(
              (run, index): Column<Figure> => ({
                name: run.name,
                number: true,
                show: ({ label }) =>
                  found[index].figures.find((each) => each.label === label)?.value ?? "",
                tone: ({ label }) =>
                  found[index].figures.find((each) => each.label === label)?.tone,
              }),
            ),
          ]}
          id={({ label }) => label}
          label="What it takes to stand out from luck"
          rows={first.figures}
        />
      ) : first.figures.length && found.length === 1 ? (
        <Figures items={first.figures} />
      ) : null}
    </Panel>
  );
}
