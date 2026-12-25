// src/test/setup.ts
import "@testing-library/jest-dom";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// There's no visitor in a test, unless it says so. Its cookies are the page's own
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ cookie: typeof document === "undefined" ? "" : document.cookie }),
}));

vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  ...(await import("./search-params")),
}));

// Clean up after each test
afterEach(() => {
  cleanup();
  if (typeof window !== "undefined") window.history.replaceState(null, "", "/");
});

// jsdom has no matchMedia, ResizeObserver, scrollIntoView or fonts, and Mantine needs them.
// A test can ask to run without a page, and then there's nothing to add to
if (typeof window !== "undefined") {
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  if (!document.fonts) Object.defineProperty(document, "fonts", { value: new EventTarget() });
}
