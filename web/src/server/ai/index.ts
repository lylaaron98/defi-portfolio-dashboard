/*
 * The AI that reads pasted figures. The app only knows this interface, so another company's model
 * can take over by adding one file beside `claude.ts` and returning it here.
 */
import type { Kind, Texts } from "@/features/own-figures/lib/fields";
import { claude } from "./claude";

export interface FigureReader {
  /** Lines as they'd be typed into a template. Nothing in them has been checked. */
  read(kind: Kind, text: string, signal: AbortSignal): Promise<Texts[]>;
}

/** Null until the owner has put a key in `.env`. */
export function figureReader(): FigureReader | null {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  return key ? claude(key, process.env.AI_MODEL?.trim() || undefined) : null;
}
