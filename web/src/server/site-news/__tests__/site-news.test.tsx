// SYNTHETIC: every release, company and time here is made up
import NewsRoute from "@/app/dashboard/news/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { fireEvent, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { readFeed, readTimetable } from "../feed";
import { siteNews } from "..";
import { newsSites } from "../news-sites";
import { DECISIONS, PUBLISHERS } from "../publishers";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => router,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

const CONTACT = "synthetic@example.com";

const RSS = `\uFEFF<?xml version="1.0" encoding="utf-8" ?>
<rss version="2.0"><channel><title>SYNTHETIC</title><item>
<title>SYNTHETIC Board&#39;s statement </title>
<link><![CDATA[https://www.example.com/a.htm]]></link>
<guid><![CDATA[https://www.example.com/a.htm]]></guid>
<description><![CDATA[Talk at &quot;SYNTHETIC&quot; <b>Hall</b>]]></description>
<pubDate><![CDATA[Wed, 15 Mar 2028 18:00:00 GMT]]></pubDate>
</item></channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>SYNTHETIC</title><entry>
<title>SYNTHETIC index rises 9.9%</title>
<link href="https://www.example.com/cpi.htm"/>
<id>cpi-1</id>
<content type="html">&lt;p&gt;SYNTHETIC prices &lt;b&gt;rose&lt;/b&gt;.&lt;/p&gt;</content>
<published>2028-03-14T07:50:31.965-04:00</published>
</entry></feed>`;

const TIMETABLE = [
  "BEGIN:VCALENDAR",
  "BEGIN:VTIMEZONE",
  "DTSTART:20001029T020000",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "DTSTART;TZID=US-Eastern:20280407T083000",
  "SUMMARY:Employment",
  "  Situation",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=US-Eastern:20280408T100000",
  "SUMMARY:Something else",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const online = vi.fn<(address: string, init: RequestInit) => Promise<Response>>();
const answers = async (address: string) =>
  new Response(
    address.endsWith(".ics") ? TIMETABLE : address.includes("federalreserve") ? RSS : ATOM,
  );
const show = async () =>
  renderWithProviders(<MantineProvider>{await NewsRoute()}</MantineProvider>);
const openSources = () => fireEvent.click(screen.getByRole("link", { name: "Sources" }));
let day = 0;

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard/news");
  vi.useFakeTimers({ toFake: ["Date"] });
  // Later each time, so that nothing kept from the last test is still fresh
  vi.setSystemTime(Date.UTC(2028, 2, 16 + day++, 15));
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("NEWS_CONTACT", CONTACT);
  vi.stubGlobal("fetch", online);
  online.mockReset().mockImplementation(answers);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("shows genuine news on the live site without the sample mark", async () => {
  await show();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "SYNTHETIC Board's statement" })[0]).toHaveAttribute(
    "href",
    "https://www.example.com/a.htm",
  );
  expect(screen.getAllByText("Out 14:00")).not.toHaveLength(0);
  expect(screen.queryByText(/seen/)).not.toBeInTheDocument();
  expect(screen.queryByText("Filings")).not.toBeInTheDocument();
});

it("uses the official time for a release stamped early, and shows what's due", async () => {
  await show();
  expect(screen.getAllByText("Out 08:30")).not.toHaveLength(0);
  const due = screen.getByRole("table", { name: "Coming releases" });
  expect(due).toHaveTextContent("Employment Situation");
  expect(due).toHaveTextContent("Fri 7 Apr, 08:30");
  expect(due).not.toHaveTextContent("Something else");
});

it("gives the contact address only to the publisher that asks for one", async () => {
  await show();
  const told = online.mock.calls.map(([address, init]) => ({
    host: new URL(address).host,
    agent: new Headers(init.headers).get("User-Agent"),
    redirect: init.redirect,
  }));
  expect(told).toHaveLength(10);
  for (const { host, agent, redirect } of told) {
    expect(agent?.includes(CONTACT)).toBe(host === "www.bls.gov");
    expect(redirect).toBe("error");
  }
  expect(document.body).not.toHaveTextContent(CONTACT);
});

it.each(["", "not an address", `${CONTACT}\r\nX-Other: 1`])(
  "leaves that publisher alone without a proper address (%j)",
  async (given) => {
    vi.stubEnv("NEWS_CONTACT", given);
    await show();
    expect(online.mock.calls.every(([address]) => !address.includes("bls.gov"))).toBe(true);
    openSources();
    expect(screen.getByRole("table", { name: /last checked/ })).toHaveTextContent("Not set up yet");
  },
);

it("asks as often as each publisher allows, however often the page is opened", async () => {
  vi.stubEnv("NEWS_CONTACT", "");
  const first = await show();
  first.unmount();
  const second = await show();
  second.unmount();
  expect(online).toHaveBeenCalledTimes(5);
  vi.setSystemTime(Date.now() + 31_000);
  await show();
  expect(online).toHaveBeenCalledTimes(8);
  vi.setSystemTime(Date.now() + 301_000);
  await show();
  expect(online).toHaveBeenCalledTimes(13);
});

it.each([
  ["a refusal", async () => new Response("", { status: 403 }), "It answered with error 403."],
  ["no answer", () => Promise.reject(new Error(CONTACT)), "It isn’t answering right now."],
])("keeps the last news through %s and says so", async (_, failing, problem) => {
  const { unmount } = await show();
  unmount();
  vi.setSystemTime(Date.now() + 301_000);
  online.mockImplementation(failing);
  await show();
  expect(screen.getAllByText("SYNTHETIC index rises 9.9%")).not.toHaveLength(0);
  openSources();
  const checks = screen.getByRole("table", { name: /last checked/ });
  expect(checks).toHaveTextContent(problem);
  expect(checks).toHaveTextContent("11:00:00");
  expect(document.body).not.toHaveTextContent(CONTACT);
  expect(screen.queryByText(/Example:/)).not.toBeInTheDocument();
});

it("says when a page comes instead of a feed, and never shows samples", async () => {
  online.mockImplementation(async () => new Response("<html>Access denied</html>"));
  await show();
  openSources();
  expect(screen.getByRole("table", { name: /last checked/ })).toHaveTextContent("can’t be read");
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.queryByText(/Example:/)).not.toBeInTheDocument();
});

it("never asks the engine on the live site, whatever else is set", async () => {
  vi.stubEnv("REAL_PRICES", "on");
  await show();
  expect(online).toHaveBeenCalled();
  expect(online.mock.calls.every(([address]) => address.startsWith("https://"))).toBe(true);
});

it("asks nobody anywhere else", async () => {
  vi.stubEnv("VERCEL", "");
  await show();
  expect(online).not.toHaveBeenCalled();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
});

it("reads both kinds of feed as plain text", () => {
  expect(readFeed(RSS)[0]).toMatchObject({
    title: "SYNTHETIC Board's statement",
    summary: 'Talk at "SYNTHETIC" Hall',
    at: Date.UTC(2028, 2, 15, 18),
  });
  expect(readFeed(ATOM)[0]).toMatchObject({ id: "cpi-1", summary: "SYNTHETIC prices rose ." });
});

it.each([
  ["a page", "<html></html>"],
  [
    "an unsafe link",
    RSS.replace("https://www.example.com/a.htm]]></link>", "javascript:x]]></link>"),
  ],
  ["no date", RSS.replace("Wed, 15 Mar 2028 18:00:00 GMT", "soon")],
])("refuses %s", (_, text) => {
  expect(() => readFeed(text)).toThrow();
});

it("gives news sites to a signed-in admin only", async () => {
  vi.stubEnv("NEWS_SITES", "bbc, unknown");
  const sites = async (admin: boolean) =>
    (await siteNews(admin)).releases.filter(({ kind }) => kind === "site");
  expect(await sites(false)).toEqual([]);
  expect(online.mock.calls.some(([address]) => address.includes("bbci"))).toBe(false);
  const [headline] = await sites(true);
  expect(headline).toMatchObject({ publisher: "BBC News", summary: "" });
  // Sign-in is off in this test, so nobody is an admin and the page has none
  await show();
  expect(screen.queryByText("BBC News")).not.toBeInTheDocument();
});

it("says when no news site is on, but only to an admin", async () => {
  expect((await siteNews(true)).sitesOff).toBe(true);
  expect((await siteNews(false)).sitesOff).toBe(false);
});

it("leaves out a news site's odd story and keeps the rest", () => {
  const good = RSS.slice(RSS.indexOf("<item>"), RSS.indexOf("</item>") + 7);
  const odd = good.replace("Wed, 15 Mar 2028 18:00:00 GMT", "soon");
  const both = RSS.replace(good, odd + good);
  expect(() => readFeed(both)).toThrow();
  expect(readFeed(both, true)).toHaveLength(1);
  expect(() => readFeed(RSS.replace(good, odd), true)).toThrow();
});

it("reads the same news sites as the engine", () => {
  const file = path.resolve(
    process.cwd(),
    "../engine/src/trade_engine/adapters/headline_feeds/__init__.py",
  );
  const engine = [...readFileSync(file, "utf8").matchAll(/"(https:[^"]+)"/g)].map(([, at]) => at);
  vi.stubEnv("NEWS_SITES", "all");
  const here = [...PUBLISHERS.slice(-3), ...newsSites()].flatMap(({ feeds }) => feeds);
  expect(here.map(({ address }) => address)).toEqual(engine);
});

it("refuses a page instead of a timetable", () => {
  expect(() => readTimetable("<html></html>")).toThrow();
});

it("has the same rate decision dates as the engine", () => {
  const file = path.resolve(
    process.cwd(),
    "../engine/src/trade_engine/adapters/federal_reserve/__init__.py",
  );
  const dates = [...readFileSync(file, "utf8").matchAll(/^ {4}date\((\d+), (\d+), (\d+)\),$/gm)];
  expect(
    dates.map(([, year, month, day]) =>
      [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-"),
    ),
  ).toEqual(DECISIONS);
});

it("leaves out a summary that only repeats a form of words", async () => {
  const { releases } = await siteNews(false);
  const from = (name: string) => releases.find(({ publisher }) => publisher === name);
  expect(from("White House orders")).toMatchObject({ kind: "official", summary: "" });
  expect(from("Federal Reserve")?.summary).not.toBe("");
});
