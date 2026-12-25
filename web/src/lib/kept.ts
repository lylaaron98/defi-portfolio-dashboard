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
    save(value: T) {
      const text = JSON.stringify(value);
      try {
        localStorage.setItem(key, text);
        read = { text, value };
      } catch {
        read = { ...read, value };
      }
      listeners.forEach((listener) => listener());
    },
  };
}
