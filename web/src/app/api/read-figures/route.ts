import { MOST_LETTERS } from "@/features/own-figures/lib/ai";
import { KINDS } from "@/features/own-figures/lib/fields";
import { refusal } from "@/server/accounts";
import { figureReader } from "@/server/ai";
import { ReaderProblem } from "@/server/ai/reader-problem";
import { onOwnComputer } from "@/server/real-prices";
import { z } from "zod";

const askedSchema = z.object({
  kind: z.enum(KINDS),
  text: z.string().trim().min(1).max(MOST_LETTERS),
});
const NOT_KEPT = { "Cache-Control": "no-store" };

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: NOT_KEPT });

/** Whether AI is set up. It never says anything about the key itself. */
export async function GET(request: Request) {
  if (!onOwnComputer(request) || (await refusal("owner"))) return answer({ ready: "elsewhere" });
  return answer({ ready: figureReader() ? "yes" : "no key" });
}

export async function POST(request: Request) {
  // Each try costs the owner money, so nobody else's page may start one
  const from = request.headers.get("origin");
  const ours =
    from !== null && URL.canParse(from) && new URL(from).host === request.headers.get("host");
  if (!onOwnComputer(request) || !ours) {
    return answer({ problem: "This only works on the owner’s computer." }, 403);
  }
  const refused = await refusal("owner");
  if (refused) return refused;
  const reader = figureReader();
  if (!reader) return answer({ problem: "There’s no AI key in .env yet." }, 403);

  const asked = askedSchema.safeParse(await request.json().catch(() => null));
  if (!asked.success)
    return answer({ problem: "Paste some text first, up to 20,000 letters." }, 400);
  try {
    const { kind, text } = asked.data;
    return answer({ rows: await reader.read(kind, text, request.signal) });
  } catch (error) {
    const known = error instanceof ReaderProblem;
    return answer({ problem: known ? error.message : "That didn’t work. Try again." }, 502);
  }
}
