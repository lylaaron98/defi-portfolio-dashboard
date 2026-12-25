import { fullDay } from "@/lib/format";
import { Select } from "@mantine/core";
import type { ExpiryDate } from "../lib/types";

export const inDays = (days: number) => (days === 1 ? "1 day" : `${days} days`);

interface ExpiryPickProps {
  dates: ExpiryDate[];
  date: string;
  onDate: (date: string) => void;
}

export function ExpiryPick({ dates, date, onDate }: ExpiryPickProps) {
  return (
    <Select
      allowDeselect={false}
      aria-label="Expires"
      data={dates.map((each) => ({
        value: each.date,
        label: `${fullDay(each.date)}, ${inDays(each.days)}`,
      }))}
      onChange={(next) => next && onDate(next)}
      radius="xl"
      value={date}
      w={220}
    />
  );
}
