import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

import { Button, Empty } from "./components/ui.tsx";
import { inward, outward } from "./lib/hosts.ts";
import { routeTree } from "./routeTree.gen";

/** The address this request or this window is on. */
const host = createIsomorphicFn()
  .server(() => getRequestHeader("host") ?? "")
  .client(() => location.host);

export function getRouter() {
  // On the studio address the dashboard has no /app in front of it. The app still thinks in /app
  // addresses, so links and routes are the same everywhere; only the address bar differs.
  const studio = host().toLowerCase().startsWith("studio.");
  return createRouter({
    routeTree,
    ...(studio
      ? {
          rewrite: {
            input: ({ url }: { url: URL }) => {
              url.pathname = inward(url.pathname);
              return url;
            },
            output: ({ url }: { url: URL }) => {
              url.pathname = outward(url.pathname);
              return url;
            },
          },
        }
      : {}),
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultErrorComponent: () => (
      <Empty title="This page stopped working" action={<Button onClick={() => location.reload()}>Reload</Button>}>
        Your saved work is safe.
      </Empty>
    ),
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
