"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";

export const SHOWN = ["SGD", "USD"] as const;

/** The currency totals are shown in, on this device. */
export const shownIn = kept("total-currency", z.enum(SHOWN), "SGD");
