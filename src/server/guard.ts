import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";

import { authenticate, authModeFrom } from "../lib/auth.ts";
import { sharedDomain } from "../lib/hosts.ts";
import { fromStudioBrowser, STUDIO_BROWSER } from "../lib/opens.ts";

/**
 * Client sites sit on sibling addresses, which browsers treat as the same site, so a cookie alone
 * does not prove a request came from the CRM. Changes must also carry the CRM's own origin.
 */
export function sameOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

/** Only the owner gets past this. Every server function that is not for clients uses it. */
export const owner = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { env } = await import("cloudflare:workers");
  const request = getRequest();
  const who = await authenticate(request, authModeFrom(env.AUTH as string));
  if (!who) throw new Error("Please sign in.");
  if (!sameOrigin(request)) throw new Error("This request did not come from Studio.");
  // Marks this browser as yours for a year, on the main address too, so your own looks at a link sent to a company
  // are not counted as theirs.
  if (!fromStudioBrowser(request.headers)) {
    const site = String((env as unknown as Record<string, unknown>).SITE_URL ?? "http://site.localhost:1440");
    const domain = sharedDomain(env.APP_URL as string, site);
    setCookie(STUDIO_BROWSER, "1", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: (env.APP_URL as string).startsWith("https:"),
      maxAge: 365 * 86_400,
      ...(domain ? { domain } : {}),
    });
  }
  return next({ context: { email: who.email } });
});

/**
 * For the client's private page: anyone with the link, but only from our own pages. Unexpected errors
 * are logged here and shown as one plain sentence, so a client never sees our internals.
 */
export const visitor = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { Problem } = await import("./core.server.ts");
  if (!sameOrigin(getRequest())) throw new Error("This request did not come from Studio.");
  try {
    return await next();
  } catch (error) {
    if (error instanceof Problem) throw error;
    console.error("client page", error);
    throw new Error("Something went wrong. Please try again or email us.", { cause: error });
  }
});
