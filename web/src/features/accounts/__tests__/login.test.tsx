// SYNTHETIC: the email address and password here are made up
import LoginRoute from "@/app/login/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

let state = "out";
vi.mock("@/server/accounts", () => ({ visitor: async () => ({ state, account: null }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`went to ${to}`);
  },
}));

const server = vi.fn<typeof fetch>();
const assign = vi.fn();
const show = async (next?: string) =>
  renderWithProviders(
    <MantineProvider>
      {await LoginRoute({ searchParams: Promise.resolve({ next }) })}
    </MantineProvider>,
  );
const signIn = async () => {
  await userEvent.type(screen.getByLabelText("Email"), "sample@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "made-up-password");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

beforeEach(() => {
  state = "out";
  assign.mockReset();
  server.mockReset().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", server);
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["/dashboard/news", "/dashboard/news"],
  ["https://elsewhere.example", "/dashboard"],
  ["//elsewhere.example", "/dashboard"],
  ["/dashboard/../elsewhere", "/dashboard"],
  [undefined, "/dashboard"],
])("asked for %s, it opens %s after signing in", async (next, opened) => {
  await show(next);
  await signIn();
  expect(assign).toHaveBeenCalledWith(opened);
});

it.each([
  [401, { code: "INVALID_EMAIL_OR_PASSWORD" }, /don’t match an account/],
  [403, { code: "BANNED_USER" }, /blocked/],
  [429, { message: "Too many requests." }, /Wait a minute/],
])("says why it refused with %i", async (status, body, words) => {
  server.mockImplementation(async () => Response.json(body, { status }));
  await show();
  await signIn();
  expect(screen.getByRole("alert")).toHaveTextContent(words);
  expect(assign).not.toHaveBeenCalled();
});

it("has no form while sign-in is broken, and isn't there when it's off", async () => {
  state = "broken";
  await show();
  expect(screen.getByRole("alert")).toHaveTextContent("Sign-in isn’t working");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  state = "off";
  await expect(show()).rejects.toThrow("went to /dashboard");
});
