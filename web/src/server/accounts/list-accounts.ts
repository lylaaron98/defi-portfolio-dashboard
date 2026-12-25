import { type Person, isRole } from "@/features/accounts/lib/access";
import { headers } from "next/headers";
import { accounts } from ".";

const MOST = 500;

/** Everyone who can sign in. Better Auth checks again that an admin is asking. */
export async function listAccounts(): Promise<Person[]> {
  const found = await accounts()?.api.listUsers({
    query: { limit: MOST, sortBy: "createdAt" },
    headers: new Headers(await headers()),
  });
  // Better Auth gives an empty list when its database fails, but whoever is asking is always on it
  if (!found?.users.length) throw new Error("The list of accounts couldn’t be read.");
  return found.users.map(({ id, name, email, role, banned, createdAt }) => ({
    id,
    name,
    email,
    // An unknown role can't sign in, so it shows as the smallest one, blocked
    role: isRole(role) ? role : "viewer",
    blocked: Boolean(banned) || !isRole(role),
    added: createdAt.toISOString().slice(0, 10),
  }));
}
