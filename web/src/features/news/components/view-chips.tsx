import type { View } from "../lib/views";
import classes from "./view-chips.module.css";

interface ViewChipsProps {
  views: { value: View; label: string }[];
  view: View;
  onView: (view: View) => void;
}

/** What to show, in one row that slides sideways on a phone. */
export function ViewChips({ views, view, onView }: ViewChipsProps) {
  return (
    <fieldset className={`${classes.chips} arrive`}>
      <legend className="only-heard">What to show</legend>
      {views.map(({ value, label }) => (
        <label data-view={value} key={value}>
          <input
            checked={value === view}
            name="news-view"
            onChange={() => onView(value)}
            type="radio"
            value={value}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
