/** True when a change was asked for by this app's own page. Another site's can't change anything. */
export function fromOwnPage(request: Request) {
  const from = request.headers.get("origin");
  return from !== null && URL.canParse(from) && new URL(from).host === request.headers.get("host");
}
