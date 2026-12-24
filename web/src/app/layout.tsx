import type { Metadata, Viewport } from "next";
import { Sora, Space_Grotesk } from "next/font/google";
import "@mantine/core/styles.css";
import "./globals.css";
import { ColorSchemeScript } from "@mantine/core";
import { QueryProvider } from "@/lib/query/QueryProvider";
import { MENU_PLACE_SCRIPT } from "@/features/dashboard/lib/menu-place-script";
import { ThemeProvider } from "@/features/theme/components/theme-provider";
import { WalletProvider } from "@/features/wallet/components/WalletProvider";
import { PAGE_COLOR } from "@/lib/theme/mantine-theme";

const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sora",
  weight: ["500", "600", "700", "800"],
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  weight: ["400", "500", "700"],
});

// Root metadata placeholder for SEO, i18n, and theming
export const metadata: Metadata = {
  title: { default: "DeFi Portfolio Dashboard", template: "%s · PulseFi" },
  description: "Web3 trading and portfolio dashboard foundation.",
  // TODO: Add more metadata (OpenGraph, themeColor, etc.)
};

export const viewport: Viewport = { themeColor: PAGE_COLOR.dark, viewportFit: "cover" };

// Root layout: font setup, theme-ready, and architecture comments
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html data-mantine-color-scheme="dark" lang="en" suppressHydrationWarning>
      <body
        className={`${sora.variable} ${spaceGrotesk.variable} app-body`}
        suppressHydrationWarning
      >
        {/* Both run before the page is drawn, so it never flashes the other theme or menu */}
        <ColorSchemeScript defaultColorScheme="dark" />
        <script dangerouslySetInnerHTML={{ __html: MENU_PLACE_SCRIPT }} />
        <ThemeProvider>
          <QueryProvider>
            <WalletProvider>{children}</WalletProvider>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
