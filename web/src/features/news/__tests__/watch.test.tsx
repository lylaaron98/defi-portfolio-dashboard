// SYNTHETIC: the rate decision here is made up. The channels are real, and nothing here asks YouTube
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { fireEvent, screen } from "@testing-library/react";
import { NewsPage } from "../components/news-page";
import { CHANNELS } from "../lib/channels";
import type { News } from "../lib/types";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const news: News = {
  today: "2028-01-04",
  releases: [],
  calendar: [
    { id: "a", day: "2028-01-05", time: "14:00", title: "Interest rate decision", topic: "Fed" },
  ],
};
const show = (source: string | null) => {
  window.history.replaceState(null, "", "/dashboard/news?tab=watch");
  return renderWithProviders(
    <MantineProvider>
      <NewsPage news={news} source={source} />
    </MantineProvider>,
  );
};
const player = () => document.querySelector("iframe");

it("asks YouTube for nothing until someone presses play", () => {
  show("SYNTHETIC");
  expect(player()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Play Bloomberg Television" }));
  const address = new URL(player()?.src ?? "");
  expect(address.host).toBe("www.youtube-nocookie.com");
  expect(address.searchParams.get("channel")).toBe(CHANNELS[0].id);
  // YouTube refuses to play when it can't tell which site is asking
  expect(player()).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
});

it("changes channel, and links to the same one on YouTube", () => {
  show("SYNTHETIC");
  fireEvent.click(screen.getByRole("button", { name: /^Play/ }));
  const cna = screen.getByRole("button", { name: /^CNA/ });
  fireEvent.click(cna);
  expect(cna).toHaveAttribute("aria-pressed", "true");
  expect(player()).toHaveAttribute("title", "CNA, live on YouTube");
  expect(screen.getByRole("link", { name: "Open on YouTube" })).toHaveAttribute(
    "href",
    expect.stringContaining(new URL(player()?.src ?? "").searchParams.get("channel") ?? "none"),
  );
});

it("stops playing when another tab opens", () => {
  show("SYNTHETIC");
  fireEvent.click(screen.getByRole("button", { name: /^Play/ }));
  fireEvent.click(screen.getByRole("link", { name: "Feed" }));
  expect(player()).toBeNull();
});

it("says when the Federal Reserve speaks next, but never from a made-up date", () => {
  const { unmount } = show("SYNTHETIC");
  expect(screen.getByRole("button", { name: /^Federal Reserve/ })).toHaveTextContent(
    /Next: .*5 Jan.*, 14:30 New York/,
  );
  unmount();
  show(null);
  expect(screen.getByRole("button", { name: /^Federal Reserve/ })).not.toHaveTextContent("Next");
});
