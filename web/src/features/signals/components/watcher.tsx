"use client";

import { QueryProvider } from "@/lib/query/QueryProvider";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSavedMonitors } from "../hooks/use-saved-monitors";
import { type Notice, useWatch } from "../hooks/use-watch";
import { type Board, recent } from "../lib/board";
import { lastAlert } from "../lib/saved";
import { pointsOf } from "../lib/watch";
import type { Signals } from "./signals-provider";

interface WatcherProps {
  onChange: (signals: Signals) => void;
}

function Watch({ onChange }: WatcherProps) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const { saved, problem, again, startAgain, change } = useSavedMonitors();
  const notice = useCallback(
    (more: Notice[]) =>
      setNotices((before) =>
        [...more, ...before.filter(({ id }) => more.every((each) => each.id !== id))].slice(0, 20),
      ),
    [],
  );
  const {
    states,
    now,
    feed,
    moving,
    status,
    problem: stopped,
    lost,
  } = useWatch(saved, change, notice);

  const board = useMemo((): Board | null => {
    if (!saved) return null;
    const live = { ...feed, now };
    return {
      now,
      change,
      events: saved.events,
      rows: saved.monitors.map((monitor) => ({
        monitor,
        state: states[monitor.id] ?? { show: monitor.on ? "waiting" : "off" },
        alertedAt: lastAlert(saved, monitor.id),
        count: saved.events.filter(({ id, said }) => id === monitor.id && said === "alert").length,
        points: recent(pointsOf(monitor.symbol, live)),
      })),
    };
  }, [saved, states, now, feed, change]);

  useEffect(() => {
    onChange({
      board,
      problem: saved ? undefined : problem,
      again: () => void again(),
      startAgain: () => void startAgain(),
      stopped: status === "stopped" ? stopped : undefined,
      lost,
      moving,
      notices,
      dismiss: () => setNotices([]),
    });
  }, [onChange, board, saved, problem, again, startAgain, status, stopped, lost, moving, notices]);
  return null;
}

/** Shows nothing itself. The bell, the banner and the page show what it finds. */
export function Watcher(props: WatcherProps) {
  return (
    <QueryProvider>
      <Watch {...props} />
    </QueryProvider>
  );
}
