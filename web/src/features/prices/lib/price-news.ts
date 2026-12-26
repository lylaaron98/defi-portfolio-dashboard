import { contractPriceSchema } from "@/features/options/lib/types";
import { z } from "zod";
import { quoteSchema } from "./chart-data";

/** What changed on a connection that sends prices. */
export const newsSchema = z.object({
  quotes: z.array(quoteSchema),
  contracts: z.array(contractPriceSchema),
});
export type News = z.infer<typeof newsSchema>;
