/**
 * drizzle-kit (v0 layout, with snapshots) generates into ./drizzle; Alchemy
 * applies a *flat* folder of .sql files from ./migrations. Copy any new
 * generated migrations across. Never edit or delete an applied migration.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const src = join(root, "drizzle");
const dst = join(root, "migrations");
const have = new Set(await readdir(dst));
let copied = 0;
for (const f of (await readdir(src)).filter((name) => name.endsWith(".sql")).toSorted()) {
  if (have.has(f)) continue;
  await Bun.write(join(dst, f), Bun.file(join(src, f)));
  console.log(`migrations/${f}`);
  copied++;
}
console.log(copied ? `copied ${copied} migration(s)` : "migrations up to date");
