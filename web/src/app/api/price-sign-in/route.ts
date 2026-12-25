import { refusal } from "@/server/accounts";
import { disconnect, finishSignIn, startSignIn } from "@/server/site-prices";
import { PriceProblem } from "@/server/site-prices/price-problem";
import { z } from "zod";

const askedSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("start"), way: z.enum(["return", "copy"]) }),
  z.object({ step: z.literal("finish"), address: z.string().trim().max(4000) }),
]);

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store" } });
const NOT_HERE = "Prices can only be connected on the live site, by an admin.";

/** Another site's page can't connect or disconnect anything. */
const ours = (request: Request) => {
  const from = request.headers.get("origin");
  return from !== null && URL.canParse(from) && new URL(from).host === request.headers.get("host");
};

async function answered(work: () => Promise<object | null>) {
  try {
    const done = await work();
    return done ? answer(done) : answer({ problem: NOT_HERE }, 403);
  } catch (error) {
    const known = error instanceof PriceProblem;
    return answer({ problem: known ? error.message : "That didn’t work. Try again." }, 502);
  }
}

/** Starts a sign-in, or finishes one from an address the owner copied. */
export async function POST(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  if (!ours(request)) return answer({ problem: NOT_HERE }, 403);
  const asked = askedSchema.safeParse(await request.json().catch(() => null));
  if (!asked.success) return answer({ problem: "That can’t be read." }, 400);
  const { data } = asked;
  if (data.step === "start") {
    return answered(async () => {
      const address = await startSignIn(request, data.way);
      return address ? { address } : null;
    });
  }
  if (!URL.canParse(data.address)) {
    return answer({ problem: "Copy the whole address, starting with http." }, 400);
  }
  const { searchParams } = new URL(data.address);
  return answered(async () =>
    (await finishSignIn(request, searchParams, "copy")) ? { done: true } : null,
  );
}

/** Forgets the permission. */
export async function DELETE(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  if (!ours(request)) return answer({ problem: NOT_HERE }, 403);
  return answered(async () => ((await disconnect(request)) ? { done: true } : null));
}
