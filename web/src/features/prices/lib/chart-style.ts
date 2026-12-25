"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";

const styleSchema = z.object({ candles: z.boolean(), averages: z.boolean() });

/** How the price chart is drawn, kept in this browser. */
export const chartStyle = kept("chart-style", styleSchema, { candles: false, averages: false });
