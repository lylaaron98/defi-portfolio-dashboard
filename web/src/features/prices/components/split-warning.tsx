import { fullDay, signedPercent } from "@/lib/format";
import { Alert } from "@mantine/core";
import type { DayMove } from "../lib/past";

/** Said where one day's change is too big to be ordinary trading. */
export function SplitWarning({ symbol, move }: { symbol: string; move: DayMove }) {
  return (
    <Alert color="yellow" radius="lg" title={`${symbol} may have been split`} variant="light">
      Its price changed {signedPercent(move.change)} on {fullDay(move.day)}. These prices aren’t
      adjusted for splits, so figures that go back past that day are probably wrong.
    </Alert>
  );
}
