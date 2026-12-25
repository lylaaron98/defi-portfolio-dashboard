import { problemSchema } from "@/features/prices/lib/chart-data";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Wallet, walletSchema } from "./wallet";

const KEY = ["wallet"];

async function ask(init?: RequestInit) {
  const answer = await fetch("/api/wallets", init);
  const content: unknown = await answer.json();
  if (!answer.ok) throw new Error(problemSchema.parse(content).problem);
  return content;
}

export function useWallet() {
  return useQuery<Wallet, Error>({
    queryKey: KEY,
    queryFn: async ({ signal }) => walletSchema.parse(await ask({ signal })),
    // Each look sends the addresses to the service, so it only looks when the page opens or is asked
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

type Change = { add: { name: string; address: string } } | { remove: string };

export function useWalletChange() {
  const client = useQueryClient();
  return useMutation<unknown, Error, Change>({
    mutationFn: (change) =>
      ask({
        method: "add" in change ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("add" in change ? change.add : { address: change.remove }),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
