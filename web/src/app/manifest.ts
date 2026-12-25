import { ROUTES } from "@/lib/constants/routes";
import { PAGE_COLOR } from "@/lib/theme/mantine-theme";
import type { MetadataRoute } from "next";

/** What a phone needs to install the site as an app. Anyone can read this, so it holds nothing private. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Phones know an installed app by this, so it never changes
    id: "/",
    name: "PulseFi",
    short_name: "PulseFi",
    description: "Stocks, options and crypto in one place.",
    start_url: ROUTES.DASHBOARD,
    scope: "/",
    display: "standalone",
    background_color: PAGE_COLOR.dark,
    theme_color: PAGE_COLOR.dark,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // Android cuts this one to its own shape
      { src: "/icons/icon-512-full.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
