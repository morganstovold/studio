import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Alchemy's Cloudflare.Website.Vite injects @cloudflare/vite-plugin at build/dev
// time, so no Cloudflare/wrangler config is needed here.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  // Browsers that understand light-dark(), so both themes ship as written and match `bun dev`.
  build: { cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"] },
  plugins: [tailwindcss(), tanstackStart(), react()],
});
