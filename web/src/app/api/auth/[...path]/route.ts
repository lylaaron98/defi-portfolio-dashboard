import { accounts } from "@/server/accounts";

/** The only doors into Better Auth. It has many more, and the app needs none of them. */
const OPEN = [
  "/api/auth/sign-in/email",
  "/api/auth/sign-out",
  "/api/auth/change-password",
  "/api/auth/admin/create-user",
  "/api/auth/admin/set-role",
  "/api/auth/admin/set-user-password",
  "/api/auth/admin/ban-user",
  "/api/auth/admin/unban-user",
  "/api/auth/admin/remove-user",
];

export async function POST(request: Request) {
  const auth = accounts();
  if (!auth || !OPEN.includes(new URL(request.url).pathname)) {
    return new Response(null, { status: 404 });
  }
  try {
    return await auth.handler(request);
  } catch {
    console.error("A sign-in request failed. The accounts database may be out of reach.");
    return Response.json({ message: "Sign-in isn’t working right now." }, { status: 503 });
  }
}
