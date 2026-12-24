import type { Tone } from "@/lib/format";
import classes from "./figures.module.css";

export interface Figure {
  label: string;
  value: string;
  note?: string;
  tone?: Tone;
  /** Sets the last line of a sum apart. */
  total?: boolean;
}

/** The few numbers a page leads with. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className={classes.figures}>
      {items.map(({ label, value, note, tone }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd data-tone={tone}>{value}</dd>
          {note ? <dd className={classes.note}>{note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** A sum or a list of facts, one to a line. */
export function Lines({ items }: { items: Figure[] }) {
  return (
    <dl className={classes.lines}>
      {items.map(({ label, value, tone, total }) => (
        <div data-total={total || undefined} key={label}>
          <dt>{label}</dt>
          <dd data-tone={tone}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
