import { orderSchema, type Saved } from "@/features/signals/lib/saved";
import { refusal, visitor } from "@/server/accounts";
import { changeMonitors, clearMonitors, MonitorProblem, readMonitors } from "@/server/monitors";
import { fromOwnPage } from "@/server/own-page";

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store" } });

const ELSEWHERE = { problem: "That didn’t come from PulseFi." };

/** Works on the visitor's own monitors. Nobody can name another account. */
async function answered(work: (userId: string) => Promise<Saved>) {
  const { account } = await visitor();
  if (!account) return answer({ problem: "Monitors need an account. Set up sign-in first." }, 403);
  try {
    return answer(await work(account.id));
  } catch (error) {
    const known = error instanceof MonitorProblem;
    if (!known)
      console.warn(`monitors: ${error instanceof Error ? error.name : "unknown problem"}`);
    return answer(
      { problem: known ? error.message : "Your monitors can’t be reached right now." },
      known ? 409 : 503,
    );
  }
}

export async function GET() {
  const refused = await refusal("owner");
  return refused ?? answered(readMonitors);
}

/** Makes one change, and answers with everything as it is after it. */
export async function POST(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  if (!fromOwnPage(request)) return answer(ELSEWHERE, 403);
  const order = orderSchema.safeParse(await request.json().catch(() => null));
  if (!order.success) return answer({ problem: "That can’t be read." }, 400);
  return answered((userId) => changeMonitors(userId, order.data));
}

/** Removes all of them, which the page only offers when they can't be opened. */
export async function DELETE(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return fromOwnPage(request) ? answered(clearMonitors) : answer(ELSEWHERE, 403);
}
