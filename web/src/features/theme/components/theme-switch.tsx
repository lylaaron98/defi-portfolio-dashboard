"use client";

import { turnTo } from "@/features/theme/lib/turn-to";
import { PAGE_COLOR } from "@/lib/theme/mantine-theme";
import { useMantineColorScheme } from "@mantine/core";
import { type MouseEvent, useEffect, useSyncExternalStore } from "react";
import classes from "./theme-switch.module.css";

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];
const never = () => () => {};

function Rays() {
  return RAYS.map((turn) => (
    <line key={turn} transform={`rotate(${turn} 12 12)`} x1="12" x2="12" y1="3.1" y2="4.9" />
  ));
}

/** Turns the app between its light and dark themes. The sun goes through an eclipse to the moon. */
export function ThemeSwitch() {
  const { colorScheme, setColorScheme } = useMantineColorScheme({ keepTransitions: true });
  // The server draws the dark theme, because only the browser knows the saved one
  const dark = useSyncExternalStore(
    never,
    () => colorScheme !== "light",
    () => true,
  );

  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? PAGE_COLOR.dark : PAGE_COLOR.light);
  }, [dark]);

  const turn = ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
    const next = dark ? "light" : "dark";
    turnTo(next, currentTarget, () => setColorScheme(next));
  };

  return (
    <button
      aria-checked={dark}
      aria-label="Dark theme"
      className={classes.switch}
      onClick={turn}
      role="switch"
      type="button"
    >
      <svg aria-hidden className={`${classes.rest} ${classes.restSun}`} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="3.6" />
        <Rays />
      </svg>
      <svg aria-hidden className={`${classes.rest} ${classes.restMoon}`} viewBox="0 0 24 24">
        <path d="M12.6 4.2a7.9 7.9 0 1 0 7.2 11.2A6.7 6.7 0 0 1 12.6 4.2Z" />
      </svg>
      <span className={classes.knob}>
        <svg aria-hidden viewBox="0 0 24 24">
          <defs>
            <mask id="day-night-moon">
              <circle cx="12" cy="12" fill="#fff" r="7.2" />
              <circle className={classes.shade} cx="12" cy="12" fill="#000" r="7.2" />
            </mask>
          </defs>
          <g className={classes.rays}>
            <Rays />
          </g>
          <circle className={classes.sun} cx="12" cy="12" r="4.2" />
          <circle className={classes.halo} cx="12" cy="12" r="7.2" />
          <circle className={classes.ring} cx="12" cy="12" r="7.2" />
          <circle className={classes.glint} cx="17.1" cy="6.9" r="1.5" />
          <rect className={classes.moon} height="24" mask="url(#day-night-moon)" width="24" />
        </svg>
      </span>
    </button>
  );
}
