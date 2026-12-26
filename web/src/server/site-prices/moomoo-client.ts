/*
 * Sends one question at a time to moomoo's online service, with the admin's own approval. Nothing here
 * is stored.
 */
import { z } from "zod";
import { type Approval, BASE, fresh } from "./moomoo-sign-in";
import { PriceProblem } from "./price-problem";

const BUSY = -11;
const FAILED = -5;
const DENIED = -9;
const REASONS: Record<number, string> = {
  [DENIED]: "moomoo says your account can’t see these prices.",
  [-7]: "moomoo doesn’t know that share.",
  [BUSY]: "moomoo says that’s too many requests. Wait a minute.",
  [-12]: "Your moomoo account has used up its past prices for this week.",
};
/** How long to wait before the one more try. */
const PAUSE = 700;

// Checked first, because a refusal has no data. Some of moomoo's answers use the shorter name
const outcomeSchema = z.object({ ret_code: z.number().optional(), code: z.number().optional() });

/** Something that may well work a moment later. */
class Passing extends PriceProblem {}

interface Question {
  body?: object;
  /** What to say when the approval or the account doesn't cover this question. */
  denied?: string;
}

export class MoomooClient {
  constructor(
    private readonly userId: string,
    private approval: Approval,
  ) {}

  /** A token that lasts at least a few more minutes, for a connection that stays open. */
  async access() {
    this.approval = await fresh(this.userId, this.approval);
    return this.approval.access;
  }

  async ask(path: string, question: Question = {}): Promise<unknown> {
    try {
      return await this.once(path, question);
    } catch (error) {
      if (!(error instanceof Passing)) throw error;
      await new Promise((done) => setTimeout(done, PAUSE));
      return this.once(path, question);
    }
  }

  private async once(path: string, { body, denied }: Question) {
    this.approval = await fresh(this.userId, this.approval);
    let answer = await this.send(path, body);
    // With its own words for a refusal, a question doesn't renew an approval that others still use
    if (answer.status === 401 && !denied) {
      this.approval = await fresh(this.userId, this.approval, true);
      answer = await this.send(path, body);
    }
    const { status } = answer;
    if (!answer.ok) note(path, `status ${status}`);
    if (denied && (status === 401 || status === 403)) throw new PriceProblem(denied);
    if (status === 401) {
      throw new PriceProblem("moomoo has ended your sign-in. Connect again on the Settings page.");
    }
    if (status === 429) throw new Passing(REASONS[BUSY]);
    if (!answer.ok) {
      const text = `moomoo answered with error ${status}.`;
      throw status >= 500 ? new Passing(text) : new PriceProblem(text);
    }
    const content: unknown = await answer.json().catch(() => null);
    const { ret_code, code } = readable(outcomeSchema, content);
    const result = ret_code ?? code;
    if (result === 0) return content;
    note(path, `code ${result}`);
    if (denied && result === DENIED) throw new PriceProblem(denied);
    const text = REASONS[result ?? 0] ?? `moomoo refused, with code ${result}.`;
    throw result === BUSY || result === FAILED ? new Passing(text) : new PriceProblem(text);
  }

  private async send(path: string, body?: object) {
    try {
      return await fetch(`${BASE}${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${this.approval.access}`,
          // Many companies' names come in Chinese. Its documentation doesn't say if this helps
          "Accept-Language": "en",
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      const slow = error instanceof Error && error.name === "TimeoutError";
      note(path, slow ? "no answer in time" : "not reached");
      const text = "Can’t reach moomoo. Try again in a minute.";
      // Waiting twice as long would outlast the page's own patience
      throw slow ? new PriceProblem(text) : new Passing(text);
    }
  }
}

/** Leaves the reason in the site's log. It never names a share, a list or a person. */
function note(path: string, reason: string) {
  console.warn(`moomoo ${path.split("?")[0].split("/").at(-1)}: ${reason}`);
}

export function readable<Kind>(schema: z.ZodType<Kind>, content: unknown): Kind {
  const found = schema.safeParse(content);
  if (!found.success) {
    // Only which part was wrong, never what it said
    const { path, code } = found.error.issues[0];
    console.warn(`moomoo answer: can't be read at ${path.join(".") || "the top"}, ${code}`);
    throw new PriceProblem("moomoo’s answer can’t be read.");
  }
  return found.data;
}
