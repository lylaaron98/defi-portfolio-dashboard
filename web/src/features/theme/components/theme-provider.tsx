"use client";

import { appTheme } from "@/lib/theme/mantine-theme";
import { MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";

/** The theme holds a function, so it's read in the browser rather than handed over by the server. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <MantineProvider defaultColorScheme="dark" theme={appTheme}>
      {children}
    </MantineProvider>
  );
}
