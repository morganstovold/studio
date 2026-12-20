import { createFileRoute, Outlet } from "@tanstack/react-router";

import { Shell } from "~/components/shell.tsx";

export const Route = createFileRoute("/app")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
});
