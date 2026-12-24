import { flushSync } from "react-dom";

let turns = 0;

/** Changes the theme, with the light spreading from the switch where the browser can draw that. */
export function turnTo(theme: "light" | "dark", from: Element, change: () => void) {
  const page = document.documentElement;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !document.startViewTransition) return change();

  const box = from.getBoundingClientRect();
  page.style.setProperty("--switch-x", `${box.left + box.width / 2}px`);
  page.style.setProperty("--switch-y", `${box.top + box.height / 2}px`);
  page.dataset.turning = theme;
  const turn = ++turns;
  const done = () => {
    // A second press replaces the first, which must not tidy up after both
    if (turn === turns) delete page.dataset.turning;
  };
  const transition = document.startViewTransition(() => flushSync(change));
  transition.finished.then(done, done);
}
