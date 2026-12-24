"use client";

import type { Tone } from "@/lib/format";
import { Button, UnstyledButton } from "@mantine/core";
import { IconArrowDown, IconArrowUp } from "@tabler/icons-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import classes from "./data-table.module.css";

export interface Column<Row> {
  name: string;
  show: (row: Row) => ReactNode;
  /** A quieter line under the first column. */
  sub?: (row: Row) => ReactNode;
  tone?: (row: Row) => Tone;
  number?: boolean;
  /** Left out where the table is narrow. */
  wide?: boolean;
  /** Lets the column be sorted by this. */
  by?: (row: Row) => number;
}

interface DataTableProps<Row> {
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  id: (row: Row) => string;
  picked?: string;
  onPick?: (row: Row) => void;
  /** How many rows to show before a button for the rest. */
  first?: number;
  empty?: string;
  /** How many figures fit side by side on a phone. */
  across?: number;
}

/** A table that turns into a list on a phone. A row can be picked when `onPick` is given. */
export function DataTable<Row>({
  label,
  columns,
  rows,
  id,
  picked,
  onPick,
  first = Infinity,
  empty = "Nothing to show.",
  across = 2,
}: DataTableProps<Row>) {
  const [sort, setSort] = useState<{ name: string; down: boolean } | null>(null);
  const [all, setAll] = useState(false);

  const by = columns.find(({ name }) => name === sort?.name)?.by;
  const sorted = by ? [...rows].sort((a, b) => (sort?.down ? by(b) - by(a) : by(a) - by(b))) : rows;
  const shown = all ? sorted : sorted.slice(0, first);

  if (!rows.length) return <p style={{ color: "var(--app-muted)", margin: 0 }}>{empty}</p>;

  return (
    <div>
      <div className={classes.frame} style={{ "--across": across } as CSSProperties}>
        <table aria-label={label} className={classes.table}>
          <thead>
            <tr>
              {columns.map((column) => {
                const current = sort?.name === column.name ? sort : null;
                const Arrow = current?.down ? IconArrowDown : IconArrowUp;
                return (
                  <th
                    aria-sort={current ? (current.down ? "descending" : "ascending") : undefined}
                    data-number={column.number || undefined}
                    data-wide={column.wide || undefined}
                    key={column.name}
                    scope="col"
                  >
                    {column.by ? (
                      <UnstyledButton
                        className={classes.sort}
                        onClick={() =>
                          setSort({ name: column.name, down: current ? !current.down : true })
                        }
                      >
                        {column.name}
                        {current ? <Arrow aria-hidden size={13} /> : null}
                      </UnstyledButton>
                    ) : (
                      column.name
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const key = id(row);
              return (
                <tr
                  data-pickable={onPick ? true : undefined}
                  data-picked={key === picked || undefined}
                  key={key}
                  onClick={onPick && (() => onPick(row))}
                >
                  {columns.map((column, index) => (
                    <td
                      className={index === 0 ? classes.name : undefined}
                      data-label={column.name}
                      data-number={column.number || undefined}
                      data-tone={column.tone?.(row)}
                      data-wide={column.wide || undefined}
                      key={column.name}
                    >
                      {index === 0 && onPick ? (
                        // The row's own click does the work, so this only adds the keyboard
                        <UnstyledButton aria-pressed={key === picked} className={classes.pick}>
                          {column.show(row)}
                        </UnstyledButton>
                      ) : (
                        column.show(row)
                      )}
                      {column.sub ? <span className={classes.sub}>{column.sub(row)}</span> : null}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > first ? (
        <Button mt="md" onClick={() => setAll(!all)} radius="xl" size="xs" variant="light">
          {all ? `Show the first ${first}` : `Show all ${rows.length}`}
        </Button>
      ) : null}
    </div>
  );
}
