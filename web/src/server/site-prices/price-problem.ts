/** Something the owner can act on. Its message is safe to show, and never holds a token. */
export class PriceProblem extends Error {
  constructor(
    message: string,
    /** Which message the Settings page shows after a sign-in. */
    readonly outcome: "wide" | "refused" | "failed" = "failed",
  ) {
    super(message);
  }
}
