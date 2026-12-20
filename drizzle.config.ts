import { defineConfig } from "drizzle-kit";

// drizzle-kit keeps its snapshots in ./drizzle; `bun db:generate` then copies new
// .sql files into ./migrations (flat), which Alchemy applies to D1 on dev/deploy.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
