import { problemSchema } from "@/features/prices/lib/chart-data";
import { addressSchema, newAddressSchema, walletSchema } from "@/features/wallet/lib/wallet";
import { refusal } from "@/server/accounts";
import { askEngine, onOwnComputer } from "@/server/real-prices";
import type { z } from "zod";

const LONGEST_WAIT = 30_000;

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store" } });

const elsewhere = () => answer({ problem: "This only works on the owner’s computer." }, 403);

async function passOn(request: Request, init?: RequestInit) {
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(LONGEST_WAIT)]);
  try {
    const reply = await askEngine("/wallets", signal, init);
    const content: unknown = await reply.json();
    if (!reply.ok) return answer(problemSchema.parse(content), reply.status);
    return answer(init ? { saved: true } : walletSchema.parse(content));
  } catch {
    return answer(
      {
        problem:
          "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
      },
      503,
    );
  }
}

/** Nobody else's page may add or remove an address. */
function fromTheApp(request: Request) {
  const from = request.headers.get("origin");
  return from !== null && URL.canParse(from) && new URL(from).host === request.headers.get("host");
}

async function change(request: Request, schema: z.ZodType<object>) {
  const asked = schema.safeParse(await request.json().catch(() => null));
  if (!asked.success) return answer({ problem: "That can’t be read." }, 400);
  return passOn(request, {
    method: request.method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(asked.data),
  });
}

export async function GET(request: Request) {
  if (!onOwnComputer(request)) return elsewhere();
  return (await refusal("owner")) ?? passOn(request);
}

export async function POST(request: Request) {
  if (!onOwnComputer(request) || !fromTheApp(request)) return elsewhere();
  return (await refusal("owner")) ?? change(request, newAddressSchema);
}

export async function DELETE(request: Request) {
  if (!onOwnComputer(request) || !fromTheApp(request)) return elsewhere();
  return (await refusal("owner")) ?? change(request, addressSchema);
}
