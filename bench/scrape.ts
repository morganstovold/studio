// Reads a business's public website into the bench: the text of up to seven pages and its larger pictures.
// Use: bun scrape.ts <folder> <url> <name> <city> <category>
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync, statSync, unlinkSync } from "node:fs";

const [folder, start, name = "", city = "", category = ""] = process.argv.slice(2);
if (!folder || !start) throw new Error("Give a folder and an address.");
const L = "/private/tmp/claude-501/s/611416451836/scratchpad/lab";
const D = `${L}/${folder}`;
mkdirSync(`${D}/img`, { recursive: true });
mkdirSync(`${D}/shots`, { recursive: true });
for (const f of readdirSync(`${D}/img`)) unlinkSync(`${D}/img/${f}`);
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

async function get(url: string): Promise<{ url: string; html: string } | undefined> {
  try {
    const r = await fetch(url, {
      headers: { "user-agent": UA },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("html")) return;
    return { url: r.url, html: await r.text() };
  } catch {
    return;
  }
}
const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&rsquo;|&#39;|&apos;/g, "'")
    .replace(/&quot;|&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#8211;|&ndash;|&#8212;|&mdash;/g, "-")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const text = (html: string) =>
  decode(
    html
      .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr|\/section)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();

const home = await get(start);
if (!home) throw new Error(`Could not read ${start}`);
const origin = new URL(home.url).origin;
const host = new URL(home.url).hostname.replace(/^www\./, "");
const links = new Map<string, string>();
for (const m of home.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
  try {
    const u = new URL(m[1]!, home.url);
    if (u.hostname.replace(/^www\./, "") !== host) continue;
    if (/\.(pdf|jpe?g|png|gif|zip|docx?|mp4)$/i.test(u.pathname)) continue;
    u.hash = "";
    const key = u.origin + u.pathname.replace(/\/$/, "") + u.search;
    if (key === origin || key === home.url.replace(/\/$/, "")) continue;
    if (!links.has(key)) links.set(key, text(m[2]!).slice(0, 60));
  } catch {}
}
// Pages a visitor would look for first.
const want =
  /about|service|contact|menu|price|rate|program|team|staff|attorney|practice|listing|propert|galler|portfolio|project|donat|volunteer|hours|review|testimon|faq|our-|what-we/i;
const ranked = [...links]
  .toSorted((a, b) => Number(want.test(b[0] + b[1])) - Number(want.test(a[0] + a[1])))
  .slice(0, 6);
const pages = [home, ...(await Promise.all(ranked.map(([u]) => get(u)))).filter((p) => !!p)] as {
  url: string;
  html: string;
}[];
const title = (h: string) => text(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1] ?? "");
writeFileSync(
  `${D}/pages.json`,
  JSON.stringify(pages.map((p) => ({ url: p.url, title: title(p.html), text: text(p.html).slice(0, 7000) }))),
);

// Pictures: every <img>, the largest of each srcset, backgrounds and the sharing picture.
const found = new Map<string, string>();
const add = (src: string | undefined, base: string, alt = "") => {
  if (!src || src.startsWith("data:")) return;
  try {
    const u = new URL(decode(src.trim()), base).href;
    if (/\.svg(\?|$)|sprite|pixel|spacer|gravatar|facebook\.com|google|doubleclick/i.test(u)) return;
    if (!found.has(u)) found.set(u, alt);
  } catch {}
};
for (const p of pages) {
  for (const m of p.html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const alt = decode(/\balt=["']([^"']*)/i.exec(tag)?.[1] ?? "");
    const set = /\b(?:data-)?srcset=["']([^"']+)/i.exec(tag)?.[1];
    const biggest = set
      ?.split(",")
      .map((s) => s.trim().split(/\s+/))
      .toSorted((a, b) => parseFloat(b[1] ?? "0") - parseFloat(a[1] ?? "0"))[0]?.[0];
    add(biggest ?? /\b(?:data-src|data-lazy-src|src)=["']([^"']+)/i.exec(tag)?.[1], p.url, alt);
  }
  for (const m of p.html.matchAll(/url\(\s*["']?([^"')]+\.(?:jpe?g|png|webp)[^"')]*)/gi)) add(m[1], p.url);
  add(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i.exec(p.html)?.[1], p.url);
}
const pictures: { n: number; kind: string; alt: string; width: number; height: number; from: string }[] = [];
const files: Record<number, string> = {};
let n = 0;
const seen = new Set<string>();
for (const [u, alt] of [...found].slice(0, 120)) {
  if (pictures.length >= 42) break;
  try {
    const r = await fetch(u, { headers: { "user-agent": UA, referer: home.url }, signal: AbortSignal.timeout(15000) });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !/image\/(jpeg|png|webp|gif)/.test(type)) continue;
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length < 6000 || bytes.length > 12_000_000) continue;
    const sig = `${bytes.length}:${bytes.subarray(0, 64).toString("hex")}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "jpg";
    const tmp = `${D}/img/tmp.${ext}`;
    writeFileSync(tmp, bytes);
    const info = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", tmp]).toString();
    const width = Number(/pixelWidth: (\d+)/.exec(info)?.[1] ?? 0);
    const height = Number(/pixelHeight: (\d+)/.exec(info)?.[1] ?? 0);
    const logo = /logo/i.test(u + alt) && width < 900;
    if (!logo && (width < 420 || height < 280)) {
      unlinkSync(tmp);
      continue;
    }
    n++;
    let file = `${n}.${ext}`;
    if (ext === "webp") {
      // The designer's viewer reads jpeg and png for certain.
      execFileSync("sips", ["-s", "format", "jpeg", tmp, "--out", `${D}/img/${n}.jpg`]);
      unlinkSync(tmp);
      file = `${n}.jpg`;
    } else execFileSync("mv", [tmp, `${D}/img/${file}`]);
    if (statSync(`${D}/img/${file}`).size > 1_500_000 && !file.endsWith(".gif"))
      execFileSync("sips", ["-Z", "1800", "-s", "format", "jpeg", `${D}/img/${file}`, "--out", `${D}/img/${n}.jpg`]);
    if (file !== `${n}.jpg` && statSync(`${D}/img/${file}`).size > 1_500_000) {
      unlinkSync(`${D}/img/${file}`);
      file = `${n}.jpg`;
    }
    files[n] = file;
    pictures.push({ n, kind: logo ? "logo" : "photo", alt: alt.slice(0, 120), width, height, from: u });
  } catch {}
}
writeFileSync(`${D}/pictures.json`, JSON.stringify(pictures));
writeFileSync(`${D}/files.json`, JSON.stringify(files));
writeFileSync(`${D}/facts.json`, JSON.stringify({ name, city, state: "CA", category, website: start }));
const cells = pictures
  .map(
    (x) =>
      `<figure><img src="img/${files[x.n]}"><figcaption>image-${x.n} · ${x.kind} · ${x.width}×${x.height}${x.alt ? ` · "${x.alt.slice(0, 50).replace(/</g, "")}"` : ""}</figcaption></figure>`,
  )
  .join("");
writeFileSync(
  `${D}/contact.html`,
  `<style>body{margin:12px;font:13px system-ui;display:grid;grid-template-columns:repeat(6,1fr);gap:10px}figure{margin:0}img{width:100%;height:200px;object-fit:contain;background:#eee}</style>${cells}`,
);
const rows = Math.ceil(pictures.length / 6);
execFileSync(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  [
    "--headless=new",
    "--hide-scrollbars",
    `--window-size=1500,${rows * 250 + 40}`,
    `--screenshot=${D}/contact.png`,
    `file://${D}/contact.html`,
  ],
  { stdio: "ignore" },
);
try {
  execFileSync(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [
      "--headless=new",
      "--hide-scrollbars",
      "--window-size=1440,2200",
      "--virtual-time-budget=9000",
      `--screenshot=${D}/today.png`,
      home.url,
    ],
    { stdio: "ignore", timeout: 60000 },
  );
  execFileSync("sips", [
    "-s",
    "format",
    "jpeg",
    "-s",
    "formatOptions",
    "70",
    `${D}/today.png`,
    "--out",
    `${D}/today.jpg`,
  ]);
  unlinkSync(`${D}/today.png`);
} catch {
  console.log("Their site could not be photographed.");
}
const words = pages.reduce((s, p) => s + text(p.html).split(/\s+/).length, 0);
console.log(
  `${folder}: ${pages.length} pages, ${words} words, ${pictures.length} pictures (${pictures.filter((p) => p.kind === "photo" && p.width >= 900).length} at least 900 wide)`,
);
