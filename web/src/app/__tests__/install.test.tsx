import manifest from "@/app/manifest";
import { InstallPanel } from "@/features/settings/components/install-panel";
import { ThemeProvider } from "@/features/theme/components/theme-provider";
import { isPage } from "@/features/accounts/lib/access";
import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

/** A PNG file's width and height are at bytes 16 and 20. */
const sizeOf = (file: string) => {
  const bytes = readFileSync(file);
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
};

describe("installing the app", () => {
  it("has everything Chrome asks for", () => {
    const { id, name, short_name, start_url, display, icons = [] } = manifest();
    expect({ id, name, short_name, display }).toEqual({
      id: "/",
      name: "PulseFi",
      short_name: "PulseFi",
      display: "standalone",
    });
    expect(isPage(start_url)).toBe(true);
    const plain = icons.filter(({ purpose }) => !purpose).map(({ sizes }) => sizes);
    expect(plain).toEqual(["192x192", "512x512"]);
    expect(icons.some(({ purpose }) => purpose === "maskable")).toBe(true);
  });

  it("has every icon it names, at the size it says", () => {
    for (const { src, sizes } of manifest().icons!) expect(sizeOf(`public${src}`)).toBe(sizes);
    expect(sizeOf("src/app/apple-icon.png")).toBe("180x180");
  });

  it("draws the same mark in the app as on the icon", () => {
    const line = /<path[^>]* d="([^"]+)"|<path d="([^"]+)"/;
    const drawn = (file: string) => readFileSync(file, "utf8").match(line)?.slice(1).find(Boolean);
    expect(drawn("src/components/brand/mark.tsx")).toBe(drawn("src/app/icon.svg"));
    expect(drawn("src/app/icon.svg")).toBeTruthy();
  });

  it("gives steps for both phones", () => {
    render(
      <ThemeProvider>
        <InstallPanel />
      </ThemeProvider>,
    );
    const panel = within(screen.getByRole("region", { name: "Install on your phone" }));
    expect(panel.getAllByRole("list")).toHaveLength(2);
    expect(panel.getByText(/Leave Open as Web App on/)).toBeInTheDocument();
    expect(panel.getByText(/Install app/)).toBeInTheDocument();
  });
});
