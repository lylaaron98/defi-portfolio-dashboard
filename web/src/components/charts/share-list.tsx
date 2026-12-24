import { dollars, percent } from "@/lib/format";
import classes from "./share-list.module.css";

/** Parts of a whole, biggest first, each with its bar. */
export function ShareList({ parts }: { parts: { name: string; value: number }[] }) {
  const whole = parts.reduce((sum, { value }) => sum + value, 0);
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
                <small>{percent((value / whole) * 100, 1)}</small>
              </span>
            </div>
            <div aria-hidden className={classes.track}>
              <div className="bar-grow" style={{ width: `${(value / whole) * 100}%` }} />
            </div>
          </li>
        ))}
    </ul>
  );
}
