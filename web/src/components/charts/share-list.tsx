import { dollars, percent } from "@/lib/format";
import classes from "./share-list.module.css";

/** Parts of a whole, biggest first, each with its bar. Something owed has no share of it. */
export function ShareList({ parts }: { parts: { name: string; value: number }[] }) {
  const whole = parts.reduce((sum, { value }) => sum + Math.max(value, 0), 0);
  const share = (value: number) => (value > 0 ? (value / whole) * 100 : 0);
  return (
    <ul className={classes.list}>
      {[...parts]
        .sort((a, b) => b.value - a.value)
        .map(({ name, value }) => (
          <li key={name}>
            <div className={classes.words}>
              <b>{name}</b>
              <span>
                {dollars(value)}
                {value < 0 ? null : <small>{percent(share(value), 1)}</small>}
              </span>
            </div>
            {value < 0 ? null : (
              <div aria-hidden className={classes.track}>
                <div className="bar-grow" style={{ width: `${share(value)}%` }} />
              </div>
            )}
          </li>
        ))}
    </ul>
  );
}
