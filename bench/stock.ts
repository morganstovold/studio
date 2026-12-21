// Finds sample photos in the Openverse library (free to use commercially) and adds them to a business's pictures.
// Use: bun stock.ts <folder> "<two or three plain words>" [landscape|portrait|square]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
const [folder, query, shape] = process.argv.slice(2);
if (!folder || !query) throw new Error('Use: bun stock.ts <folder> "<words>" [landscape|portrait|square]');
const D = `/private/tmp/claude-501/s/611416451836/scratchpad/lab/${folder}`;
const pictures = JSON.parse(readFileSync(`${D}/pictures.json`, "utf8")) as any[];
const files = JSON.parse(readFileSync(`${D}/files.json`, "utf8")) as Record<string, string>;
const aspect = shape === "portrait" ? "tall" : shape === "square" ? "square" : "wide";
const base = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license_type=commercial&aspect_ratio=${aspect}&page_size=14&mature=false`;
const ask = async (extra: string) =>
  ((await (await fetch(base + extra, { headers: { "user-agent": "studio-bench" } })).json()) as { results?: any[] })
    .results ?? [];
// The photo-library sources first: they are sharper and more evenly lit than the rest.
const found = { results: [...(await ask("&source=stocksnap,rawpixel")), ...(await ask(""))] };
let n = Math.max(0, ...pictures.map((p) => p.n));
const added: string[] = [];
for (const r of found.results ?? []) {
  if (added.length >= 5) break;
  if (!r.url || (r.width ?? 0) < 1000 || pictures.some((p) => p.from === r.url)) continue;
  try {
    const res = await fetch(r.url, { signal: AbortSignal.timeout(15000), headers: { "user-agent": "studio-bench" } });
    if (!res.ok || !/image\/jpeg|image\/png/.test(res.headers.get("content-type") ?? "")) continue;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < 40_000 || bytes.length > 15_000_000) continue;
    n++;
    const tmp = `${D}/img/tmp-stock`;
    writeFileSync(tmp, bytes);
    execFileSync(
      "sips",
      ["-Z", "1800", "-s", "format", "jpeg", "-s", "formatOptions", "82", tmp, "--out", `${D}/img/${n}.jpg`],
      { stdio: "ignore" },
    );
    unlinkSync(tmp);
    const info = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", `${D}/img/${n}.jpg`]).toString();
    const width = Number(/pixelWidth: (\d+)/.exec(info)?.[1] ?? 0),
      height = Number(/pixelHeight: (\d+)/.exec(info)?.[1] ?? 0);
    files[n] = `${n}.jpg`;
    pictures.push({
      n,
      kind: "stock",
      alt: String(r.title ?? "").slice(0, 100),
      width,
      height,
      from: r.url,
      credit: `${r.creator ?? "unknown"}, ${String(r.license ?? "").toUpperCase()}, via Openverse`,
      search: query,
    });
    added.push(
      `image-${n}: sample photo, ${width} by ${height}, "${String(r.title ?? "").slice(0, 60)}" -> ${D}/img/${n}.jpg`,
    );
  } catch {}
}
writeFileSync(`${D}/pictures.json`, JSON.stringify(pictures));
writeFileSync(`${D}/files.json`, JSON.stringify(files));
console.log(added.length ? added.join("\n") : "Nothing found. Try two simpler words.");
