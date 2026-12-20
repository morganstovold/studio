import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Preferences } from "@ui-sdk/react/preferences";
import type { ReactNode } from "react";

import { Empty, Toasts } from "~/components/ui.tsx";
import { theme } from "~/lib/theme.ts";

import css from "../styles.css?url";

// Screens show what they had at once and refresh behind it. Any change marks everything as out of date.
const queries = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, gcTime: 3_600_000 } } });

export const Route = createRootRoute({
  // The front page is written out by the server so visitors and search engines get real HTML. The
  // dashboard and client pages turn this off again and draw in the browser.
  ssr: true,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Studio" },
    ],
    links: [
      { rel: "stylesheet", href: css },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon.png", type: "image/png", sizes: "96x96" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: Document,
  component: () => (
    <QueryClientProvider client={queries}>
      <Outlet />
      <Toasts />
    </QueryClientProvider>
  ),
  notFoundComponent: () => <Empty title="There is nothing at this address" />,
});

function Document({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <Preferences preferences={[theme]}>{children}</Preferences>
        <Scripts />
      </body>
    </html>
  );
}
