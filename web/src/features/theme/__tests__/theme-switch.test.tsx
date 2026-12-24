import { ThemeProvider } from "@/features/theme/components/theme-provider";
import { ThemeSwitch } from "@/features/theme/components/theme-switch";
import { PAGE_COLOR } from "@/lib/theme/mantine-theme";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const inUse = () => document.documentElement.dataset.mantineColorScheme;
const renderSwitch = () =>
  render(
    <ThemeProvider>
      <ThemeSwitch />
    </ThemeProvider>,
  );

describe("ThemeSwitch", () => {
  beforeEach(() => {
    localStorage.clear();
    document.head.innerHTML = '<meta name="theme-color" content="" />';
  });

  it("starts dark, then turns light and back", async () => {
    renderSwitch();
    const control = screen.getByRole("switch", { name: "Dark theme" });
    const barColor = () => document.querySelector("meta")?.content;
    expect(control).toBeChecked();
    expect(inUse()).toBe("dark");
    expect(barColor()).toBe(PAGE_COLOR.dark);
    await userEvent.click(control);
    expect(control).not.toBeChecked();
    expect(inUse()).toBe("light");
    expect(barColor()).toBe(PAGE_COLOR.light);
    await userEvent.click(control);
    expect(control).toBeChecked();
    expect(inUse()).toBe("dark");
  });

  it("remembers the choice", async () => {
    const first = renderSwitch();
    await userEvent.click(screen.getByRole("switch"));
    first.unmount();
    renderSwitch();
    expect(screen.getByRole("switch")).not.toBeChecked();
    expect(inUse()).toBe("light");
  });
});
