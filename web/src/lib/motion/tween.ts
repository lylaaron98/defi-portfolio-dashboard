import { useEffect, useState } from "react";

const settle = (part: number) => 1 - (1 - part) ** 4;

const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Calls `draw` with 0 to 1 over the time given, slowing towards the end. Returns a way to stop. */
export function tween(milliseconds: number, draw: (part: number) => void): () => void {
  const length = prefersStill() ? 0 : milliseconds;
  const began = performance.now();
  let frame = requestAnimationFrame(function step() {
    const part = length === 0 ? 1 : Math.min(Math.max((performance.now() - began) / length, 0), 1);
    draw(settle(part));
    if (part < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/** Counts up to a number when it first appears. */
export function useCountUp(target: number, milliseconds = 600): number {
  const [value, setValue] = useState(target * 0.6);
  useEffect(
    () => tween(milliseconds, (part) => setValue(target * (0.6 + 0.4 * part))),
    [target, milliseconds],
  );
  return value;
}
