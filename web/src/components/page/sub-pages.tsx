"use client";

import { type Tab, type TabbedPage, type TabOf, TABS, tabAddress } from "@/lib/constants/tabs";
import { useGlide } from "@/lib/motion/use-glide";
import { Stack } from "@mantine/core";
import { useSearchParams } from "next/navigation";
import { Activity, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import classes from "./sub-pages.module.css";

/** Which part of a page its address asks for, or the first when it names none. */
export function useTab<Page extends TabbedPage>(page: Page): TabOf<Page> {
  const asked = useSearchParams().get("tab");
  const tabs: readonly Tab[] = TABS[page];
  return (tabs.find(({ id }) => id === asked) ?? tabs[0]).id as TabOf<Page>;
}

/** Moves to another part of the page from inside one, starting at its top. */
export function openTab<Page extends TabbedPage>(page: Page, id: TabOf<Page>) {
  window.history.pushState(null, "", tabAddress(page, id, window.location.search));
  document.documentElement.scrollTop = 0;
}

interface SubPagesProps<Page extends TabbedPage> {
  page: Page;
  label: string;
  /** What each part shows. One that's null isn't offered. */
  parts: Record<TabOf<Page>, ReactNode>;
}

/**
 * The parts of a page, one at a time. Each has its own address, so it can be bookmarked and the back
 * button works, but moving between them asks the server for nothing. A part that was opened keeps
 * what was typed and picked in it.
 */
export function SubPages<Page extends TabbedPage>({ page, label, parts }: SubPagesProps<Page>) {
  const list = useRef<HTMLDivElement>(null);
  const tabs = (TABS[page] as readonly Tab[]).filter(({ id }) => parts[id as TabOf<Page>] !== null);
  const asked = useTab(page);
  const now = useSearchParams().toString();
  const current = tabs.some(({ id }) => id === asked) ? asked : tabs[0].id;
  const [opened, setOpened] = useState([current]);
  if (!opened.includes(current)) setOpened([...opened, current]);
  const glide = useGlide(list, "x", `${current} ${tabs.length}`);

  // On a narrow phone the row can be wider than the screen
  useEffect(() => {
    const row = list.current?.parentElement;
    const item = list.current?.querySelector<HTMLElement>("[data-current]");
    if (!row || !item) return;
    row.scrollTo?.({ left: item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2 });
  }, [current]);

  const open = (event: MouseEvent, id: string) => {
    // Leaves opening in a new tab or window to the browser
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (id !== current) window.history.pushState(null, "", tabAddress(page, id, now));
  };

  return (
    <Stack gap="xl">
      <nav aria-label={`${label} pages`} className={classes.bar}>
        <div className={classes.list} ref={list}>
          {tabs.map(({ id, label: name }) => (
            <a
              aria-current={id === current ? "page" : undefined}
              className={classes.tab}
              data-current={id === current || undefined}
              href={tabAddress(page, id, now)}
              key={id}
              onClick={(event) => open(event, id)}
            >
              {name}
            </a>
          ))}
          {glide ? (
            <span
              className={classes.marker}
              data-forward={glide.forward || undefined}
              style={{ left: glide.start, right: glide.end }}
            />
          ) : null}
        </div>
      </nav>
      {tabs
        .filter(({ id }) => opened.includes(id))
        .map(({ id }) => (
          <Activity key={id} mode={id === current ? "visible" : "hidden"}>
            <Stack gap="xl">{parts[id as TabOf<Page>]}</Stack>
          </Activity>
        ))}
    </Stack>
  );
}
