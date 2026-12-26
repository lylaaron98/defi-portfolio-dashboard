import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** A phone held sideways. */
const SIDEWAYS = "(orientation: landscape) and (max-height: 500px) and (pointer: coarse)";

/**
 * Lets one part of the page fill the screen. Turning a phone sideways does it by itself while that part
 * is in sight, and turning it back undoes it. It doesn't use the browser's own full screen, because an
 * iPhone only allows that for videos. Put `part` on what should fill the screen.
 */
export function useFullScreen() {
  const part = useRef<HTMLElement>(null);
  const [full, setFull] = useState(false);
  const inSight = useRef(false);
  const byTurning = useRef(false);

  useEffect(() => {
    if (!part.current || !("IntersectionObserver" in window)) return;
    const watcher = new IntersectionObserver(
      ([{ isIntersecting }]) => {
        inSight.current = isIntersecting;
      },
      { threshold: 0.25 },
    );
    watcher.observe(part.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    const phone = window.matchMedia(SIDEWAYS);
    const turn = () => {
      if (phone.matches && inSight.current && !full) {
        byTurning.current = true;
        setFull(true);
      } else if (!phone.matches && byTurning.current) {
        setFull(false);
      }
    };
    phone.addEventListener("change", turn);
    return () => phone.removeEventListener("change", turn);
  }, [full]);

  useEffect(() => {
    if (!full) byTurning.current = false;
  }, [full]);

  useLayoutEffect(() => {
    const shown = part.current;
    if (!full || !shown) return;
    // Above everything else, whatever this part sits inside. An older browser keeps it in the page
    if (!shown.showPopover) return;
    shown.setAttribute("popover", "manual");
    shown.showPopover();
    document.documentElement.style.overflow = "hidden";
    return () => {
      shown.hidePopover();
      shown.removeAttribute("popover");
      document.documentElement.style.overflow = "";
    };
  }, [full]);

  useEffect(() => {
    if (!full) return;
    const leave = ({ key, target }: KeyboardEvent) => {
      // An open menu closes first
      const inMenu = target instanceof Element && target.closest("[data-choices]");
      if (key === "Escape" && !inMenu) setFull(false);
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [full]);

  return { part, full, setFull };
}
