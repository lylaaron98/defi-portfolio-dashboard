"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";
import { STRATEGY_NAMES } from "./strategies";
import { STUDY_NAMES, type StudyName } from "./studies";

const styleSchema = z.object({
  candles: z.boolean(),
  studies: z.array(z.enum(STUDY_NAMES)).default([]),
  strategy: z.enum(STRATEGY_NAMES).nullable().default(null),
});

const studies: StudyName[] = ["volume"];

/** How the price chart is drawn, kept in this browser. */
export const chartStyle = kept<z.infer<typeof styleSchema>>("chart-style", styleSchema, {
  candles: true,
  studies,
  strategy: null,
});
