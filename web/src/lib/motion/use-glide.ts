import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

interface Glide {
  start: number;
  end: number;
  forward: boolean;
}

/**
 * Finds where the current item sits in a list, so a marker can glide to it. `start` and `end` are
 * distances from the two ends of the list, and `forward` says which edge should lead the way.
 */
export function useGlide(
  list: RefObject<HTMLElement | null>,
  axis: "x" | "y",
  current: string,
): Glide | null {
  const [glide, setGlide] = useState<Glide | null>(null);

  useBrowserLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => {
      const item = box.querySelector<HTMLElement>("[data-current]");
      if (!item) return setGlide(null);
      const start = axis === "x" ? item.offsetLeft : item.offsetTop;
      const size = axis === "x" ? item.offsetWidth : item.offsetHeight;
      const whole = axis === "x" ? box.clientWidth : box.clientHeight;
      const end = whole - start - size;
      setGlide((last) =>
        last && last.start === start && last.end === end
          ? last
          : { start, end, forward: !last || start >= last.start },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [list, axis, current]);

  return glide;
}
