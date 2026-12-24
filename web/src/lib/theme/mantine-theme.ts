import { createTheme, defaultVariantColorsResolver } from "@mantine/core";

/** The colour round the browser's own bars, matching the top of the page. */
export const PAGE_COLOR = { dark: "#0b0a0a", light: "#f1ebe7" };

export const appTheme = createTheme({
  primaryColor: "champagne",
  primaryShade: { light: 8, dark: 3 },
  autoContrast: true,
  variantColorResolver: (input) => {
    const colors = defaultVariantColorsResolver(input);
    if ((input.color ?? "champagne") !== "champagne") return colors;
    // Dark words on the pale buttons of the dark theme, and pale words on the light theme's
    if (input.variant === "filled") {
      return { ...colors, color: "var(--mantine-primary-color-contrast)" };
    }
    if (input.variant === "light") {
      return {
        ...colors,
        background: "var(--app-soft)",
        hover: "var(--app-soft-hover)",
        color: "var(--app-text)",
      };
    }
    return colors;
  },
  black: "#1d1714",
  white: "#fffcf9",
  cursorType: "pointer",
  fontFamily: "Space Grotesk, sans-serif",
  headings: {
    fontFamily: "Sora, Space Grotesk, sans-serif",
  },
  defaultRadius: "md",
  colors: {
    champagne: [
      "#fbf4ec",
      "#f1e2d3",
      "#e8d5c4",
      "#dcc0a8",
      "#cfab8e",
      "#b8937a",
      "#97775f",
      "#785c48",
      "#54402f",
      "#3a2c21",
    ],
    teal: [
      "#e9f4ed",
      "#d6e9de",
      "#b8d9c6",
      "#98c8ae",
      "#7bb898",
      "#4fa07b",
      "#378765",
      "#256b4e",
      "#19543c",
      "#123f2d",
    ],
    // Mantine draws its own surfaces with these two, so both are warm here
    gray: [
      "#f8f3ef",
      "#f1eae5",
      "#e7ddd6",
      "#dacfc7",
      "#c6bab1",
      "#8d8078",
      "#584d46",
      "#463c36",
      "#322a26",
      "#1d1714",
    ],
    dark: [
      "#efe7e0",
      "#cfc4bb",
      "#a89c93",
      "#8a7e76",
      "#494340",
      "#363130",
      "#242120",
      "#161413",
      "#100e0e",
      "#0b0a0a",
    ],
  },
});
