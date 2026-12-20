// Draws a page in the installed Chrome and saves it as pictures: the whole page on a large screen, a tablet and a
// phone, plus the first screen of the large screen and the phone.
// Use: bun shot.ts <file.html or url> <output folder> [name]
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [target, out = ".", name = "page"] = process.argv.slice(2);
if (!target) throw new Error("Give a file or an address.");
const url = /^https?:/.test(target) ? target : `file://${resolve(target)}`;
mkdirSync(out, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=/private/tmp/claude-501/s/611416451836/scratchpad/lab/.chrome-${port}`,
    "--hide-scrollbars",
    "--no-first-run",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
  let ws = "";
  for (let i = 0; i < 50 && !ws; i++) {
    await sleep(200);
    try {
      const tabs = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as {
        type: string;
        webSocketDebuggerUrl: string;
      }[];
      ws = tabs.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? "";
    } catch {}
  }
  if (!ws) throw new Error("Chrome did not start.");
  const socket = new WebSocket(ws);
  await new Promise((r) => socket.addEventListener("open", r, { once: true }));
  let id = 0;
  const waiting = new Map<number, (v: any) => void>();
  socket.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)!(m.result ?? m.error);
      waiting.delete(m.id);
    }
  });
  const send = (method: string, params: object = {}) =>
    new Promise<any>((r) => {
      waiting.set(++id, r);
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send("Page.enable");
  const screens = [
    { label: "large", width: 1440, height: 900, mobile: false, first: true },
    { label: "tablet", width: 820, height: 1100, mobile: true, first: false },
    { label: "phone", width: 390, height: 844, mobile: true, first: true },
  ];
  const notes: string[] = [];
  for (const s of screens) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: s.width,
      height: s.height,
      deviceScaleFactor: 1,
      mobile: s.mobile,
    });
    await send("Page.navigate", { url });
    await sleep(2500);
    const grab = async (file: string, clip?: object) => {
      const shot = await send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 80,
        captureBeyondViewport: !!clip,
        ...(clip ? { clip } : {}),
      });
      writeFileSync(`${out}/${file}`, Buffer.from(shot.data, "base64"));
    };
    if (s.first) await grab(`${name}-${s.label}-first.jpg`);
    const size = await send("Runtime.evaluate", {
      expression: "JSON.stringify({h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth})",
      returnByValue: true,
    });
    const { h, w } = JSON.parse(size.result.value);
    if (w > s.width + 1) notes.push(`${s.label}: the page is ${w - s.width}px wider than the screen (sideways scroll)`);
    // Tall pages are cut into pieces of at most 2400px so each picture stays readable.
    const piece = s.width >= 1000 ? 2400 : 2600;
    for (let y = 0, n = 1; y < h && n <= 6; y += piece, n++)
      await grab(`${name}-${s.label}-${n}.jpg`, {
        x: 0,
        y,
        width: s.width,
        height: Math.min(piece, h - y),
        scale: s.width >= 1000 ? 0.7 : 1,
      });
    notes.push(`${s.label}: ${s.width}px wide, page ${h}px tall`);
  }
  console.log(notes.join("\n"));
  socket.close();
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(`/private/tmp/claude-501/s/611416451836/scratchpad/lab/.chrome-${port}`, { recursive: true, force: true });
}
