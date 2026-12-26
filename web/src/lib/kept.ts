"use client";

import { useSyncExternalStore } from "react";
import type { ZodType } from "zod";

/**
 * One small thing kept in this browser and nowhere else. `none` stands for nothing saved, or something
 * that can't be read. If storage is switched off, it lasts until the page is closed.
 */
export function kept<T>(key: string, schema: ZodType<T>, none: T) {
  const listeners = new Set<() => void>();
  let read: { text: string | null; value: T } = { text: null, value: none };

  const valueOf = (text: string): T => {
    try {
      return schema.parse(JSON.parse(text));
    } catch {
      return none;
    }
  };

  const current = (): T => {
    let text: string | null;
    try {
      text = localStorage.getItem(key);
    } catch {
      return read.value;
    }
    if (text !== read.text) read = { text, value: text ? valueOf(text) : none };
    return read.value;
  };

  const listen = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  };

  return {
    current,
    use: () => useSyncExternalStore(listen, current, () => none),
    /** False when this browser won't keep it past closing the page. */
    save(value: T): boolean {
      const text = JSON.stringify(value);
      let saved = true;
      try {
        localStorage.setItem(key, text);
        read = { text, value };
      } catch {
        read = { ...read, value };
        saved = false;
      }
      listeners.forEach((listener) => listener());
      return saved;
    },
    listen,
    /** True when something has been saved, even if it can't be read. */
    changed: () => {
      try {
        return localStorage.getItem(key) !== null;
      } catch {
        return read.text !== null;
      }
    },
    /** Goes back to nothing saved. False when this browser won't let go of it. */
    forget(): boolean {
      let gone = true;
      try {
        localStorage.removeItem(key);
      } catch {
        gone = false;
      }
      read = { text: null, value: none };
      listeners.forEach((listener) => listener());
      return gone;
    },
  };
}
