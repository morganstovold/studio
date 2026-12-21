import { env } from "cloudflare:workers";

import { faultsIn, type Measured, MEASURE, PROTOTYPE_POLICY } from "../lib/look.ts";

/** One screenshot, as Claude sees it. */
export interface Shot {
  readonly label: string;
  readonly base64: string;
}
export interface Look {
  readonly shots: Shot[];
  /** Faults that were measured rather than judged, as instructions to fix them. */
  readonly faults: string[];
}

/**
 * A page has to hold up between the usual sizes too. Those are measured, but not shown to Claude. Of the very wide
 * screen only the two ends are shown, the first screen and the foot: that is where a page that stops growing, or
 * grows without limit, gives itself away, and two small pictures cost little.
 */
const SCREENS = [
  { at: "On a large screen", width: 1440, height: 900, slice: 1500, scale: 0.6, phone: false, show: true },
  // Body text has to stay readable in the picture: at half size a judge read small letters as missing ones.
  { at: "On a tablet", width: 820, height: 1180, slice: 1700, scale: 0.7, phone: false, show: true },
  { at: "On a phone", width: 390, height: 844, slice: 2000, scale: 0.7, phone: true, show: true },
  { at: "On a small laptop", width: 1100, height: 760, slice: 0, scale: 0, phone: false, show: false },
  { at: "On a very wide screen", width: 1920, height: 1080, slice: 0, scale: 0.5, phone: false, show: "ends" },
  { at: "On a small phone", width: 350, height: 700, slice: 0, scale: 0, phone: true, show: false },
];
/** The first use on a computer may have to fetch the browser, which should not hold up a design. */
const PATIENCE = 60_000;

const within = <T>(work: Promise<T>, ms: number, what: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} took too long`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

/** A browser spoken to directly in its own language, which works the same here and on Cloudflare. */
async function openBrowser() {
  const response = await env.BROWSER.fetch("https://browser/v1/devtools/browser", {
    headers: { Upgrade: "websocket" },
  });
  const socket = response.webSocket;
  if (!socket) throw new Error(`no browser, status ${response.status}`);
  const id = response.headers.get("cf-browser-session-id");
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const fail = () => {
    for (const { reject } of waiting.values()) reject(new Error("the browser closed"));
    waiting.clear();
  };
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data as ArrayBuffer)) as {
      id?: number;
      result?: unknown;
      error?: { message: string };
    };
    const one = message.id === undefined ? undefined : waiting.get(message.id);
    if (!one) return;
    waiting.delete(message.id!);
    if (message.error) one.reject(new Error(message.error.message));
    else one.resolve(message.result);
  });
  socket.addEventListener("close", fail);
  socket.addEventListener("error", fail);
  socket.accept();
  let last = 0;
  return {
    send: <T>(method: string, params: object = {}, sessionId?: string) =>
      within(
        new Promise<T>((resolve, reject) => {
          const n = ++last;
          waiting.set(n, { resolve: resolve as (value: unknown) => void, reject });
          socket.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
        }),
        25_000,
        method,
      ),
    close: async () => {
      socket.close();
      // Left open, it would count as time used.
      if (id) await env.BROWSER.fetch(`https://browser/v1/devtools/browser/${id}`, { method: "DELETE" });
    },
  };
}

type Browser = Awaited<ReturnType<typeof openBrowser>>;

/**
 * Photographs a public website as a visitor sees it today: the first screen and the one below it. The address
 * must already have been checked to be public. Returns nothing when it cannot be done, which is never a reason
 * to stop a design.
 */
export async function siteToday(url: string): Promise<Shot[] | undefined> {
  let browser: Browser | undefined;
  try {
    browser = await within(openBrowser(), PATIENCE, "Opening the browser");
    const { targetId } = await browser.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send<{ sessionId: string }>("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    const send = <T>(method: string, params?: object) => browser!.send<T>(method, params, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url });
    // Long enough for pictures and a first animation, short enough not to hold up the design.
    await send("Runtime.evaluate", {
      expression: "new Promise((done) => setTimeout(done, 6000))",
      awaitPromise: true,
    }).catch(() => undefined);
    const shots: Shot[] = [];
    for (const y of [0, 900]) {
      const { data } = await send<{ data: string }>("Page.captureScreenshot", {
        format: "jpeg",
        quality: 70,
        captureBeyondViewport: true,
        clip: { x: 0, y, width: 1440, height: 900, scale: 0.6 },
      });
      shots.push({ label: y === 0 ? "the first screen" : "the screen below it", base64: data });
    }
    await browser.send("Target.closeTarget", { targetId });
    return shots;
  } catch (error) {
    console.error("site today", error instanceof Error ? error.message : "failed");
    return undefined;
  } finally {
    void browser?.close().catch(() => undefined);
  }
}

async function see(browser: Browser, page: string, screen: (typeof SCREENS)[number], take: boolean): Promise<Look> {
  const { targetId } = await browser.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
  const send = <T>(method: string, params?: object) => browser.send<T>(method, params, sessionId);
  await send("Emulation.setDeviceMetricsOverride", {
    width: screen.width,
    height: screen.height,
    deviceScaleFactor: 1,
    mobile: screen.phone,
  });
  // Sections that fade in on scroll would be photographed while still invisible.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
  await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: page });
  const { result, exceptionDetails } = await send<{
    result: { value?: Measured };
    exceptionDetails?: { text: string };
  }>("Runtime.evaluate", { expression: MEASURE, awaitPromise: true, returnByValue: true });
  if (!result.value) throw new Error(exceptionDetails?.text ?? "the page could not be measured");
  const shots: Shot[] = [];
  const height = Math.min(result.value.height, 9000);
  // Whether to take pictures is decided once, and y moves down the page on every turn.
  // oxlint-disable-next-line no-unmodified-loop-condition
  for (let y = 0; take && screen.show && y < height;) {
    // The first picture is exactly what a visitor sees before scrolling.
    const left = height - y;
    const most = y === 0 || screen.show === "ends" ? screen.height : screen.slice;
    // A last strip a few lines tall reads as a page that breaks at the end, so it joins the piece before it.
    const tall = y > 0 && left - most < 400 ? left : Math.min(most, left);
    const { data } = await send<{ data: string }>("Page.captureScreenshot", {
      format: "jpeg",
      quality: 75,
      captureBeyondViewport: true,
      clip: { x: 0, y, width: screen.width, height: tall, scale: screen.scale },
    });
    shots.push({
      label: `${screen.at}, ${screen.width} wide, ${y === 0 ? "the first screen before scrolling" : screen.show === "ends" ? "the foot of the page, with everything between left out" : `from ${y} to ${y + tall} pixels down`}`,
      base64: data,
    });
    y += tall;
    // Of a screen shown by its ends, the only other picture is the foot of the page.
    if (screen.show === "ends") {
      if (y >= height) break;
      y = Math.max(y, height - screen.height);
    }
  }
  await browser.send("Target.closeTarget", { targetId });
  return { shots, faults: faultsIn(result.value, screen.at, screen.phone) };
}

/**
 * Draws a page on six sizes of screen. `picture` gives a picture's file, so the page needs nothing from us
 * while it is drawn. Returns nothing when no browser is available: a design is still worth having without it.
 */
export async function look(
  html: string,
  picture: (n: number) => Promise<{ type: string; bytes: Uint8Array } | undefined>,
  take = true,
): Promise<Look | undefined> {
  let browser: Browser | undefined;
  const opening = openBrowser();
  // It may fail while the pictures are still being read. That is dealt with below.
  opening.catch(() => undefined);
  try {
    const files = new Map<string, string>();
    for (const n of new Set([...html.matchAll(/\bimage-(\d+)\b/g)].map(([, one]) => one!))) {
      const file = await picture(Number(n));
      if (file) files.set(n, `data:${file.type};base64,${Buffer.from(file.bytes).toString("base64")}`);
    }
    const page = html
      .replace(
        /<head\b[^>]*>/i,
        (tag) => `${tag}<meta http-equiv="Content-Security-Policy" content="${PROTOTYPE_POLICY}">`,
      )
      .replace(/\sloading\s*=\s*["']?lazy["']?/gi, "")
      .replace(/(\ssrc\s*=\s*["']?)image-(\d+)/gi, (all, before: string, n: string) =>
        files.has(n) ? `${before}${files.get(n)}` : all,
      )
      .replace(/url\(\s*(["']?)image-(\d+)\1\s*\)/gi, (all, _quote, n: string) =>
        files.has(n) ? `url("${files.get(n)}")` : all,
      );
    browser = await within(opening, PATIENCE, "Opening the browser");
    const views: Look[] = [];
    for (const screen of SCREENS) views.push(await see(browser, page, screen, take));
    // The same fault on six screens is one problem. The first screen it was seen on is enough to find it.
    const faults = new Map<string, string>();
    for (const fault of views.flatMap((v) => v.faults)) {
      const what = fault.replace(/^On an? [\w ]*?(?:screen|tablet|phone|laptop) /, "").replace(/\d+/g, "");
      if (!faults.has(what)) faults.set(what, fault);
    }
    return { shots: views.flatMap((v) => v.shots), faults: [...faults.values()] };
  } catch (error) {
    console.error("prototype look", error instanceof Error ? error.message : "failed");
    return undefined;
  } finally {
    // One that opens after we gave up is closed too.
    void opening.then((late) => late.close()).catch(() => undefined);
  }
}

/** The longest side Claude is shown. It refuses anything much larger once a conversation holds many pictures. */
export const LARGEST = 2000;
const SHOWN = 1400;

/**
 * Smaller copies of pictures that are too large to show Claude, drawn by the browser. A picture that cannot be
 * made smaller is left out of the answer, and the caller then describes it in words alone.
 */
export async function smaller(
  pictures: readonly { n: number; type: string; bytes: Uint8Array; width: number; height: number }[],
): Promise<Map<number, string>> {
  const made = new Map<number, string>();
  if (!pictures.length) return made;
  let browser: Browser | undefined;
  try {
    browser = await within(openBrowser(), PATIENCE, "Opening the browser");
    for (const p of pictures) {
      try {
        const by = SHOWN / Math.max(p.width, p.height);
        const width = Math.max(1, Math.round(p.width * by));
        const height = Math.max(1, Math.round(p.height * by));
        const { targetId } = await browser.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await browser.send<{ sessionId: string }>("Target.attachToTarget", {
          targetId,
          flatten: true,
        });
        const send = <T>(method: string, params?: object) => browser!.send<T>(method, params, sessionId);
        await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
        const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
        const src = `data:${p.type};base64,${Buffer.from(p.bytes).toString("base64")}`;
        await send("Page.setDocumentContent", {
          frameId: frameTree.frame.id,
          html: `<body style="margin:0"><img src="${src}" style="display:block;width:${width}px;height:${height}px">`,
        });
        const { result } = await send<{ result: { value?: boolean } }>("Runtime.evaluate", {
          expression: "document.images[0].decode().then(() => true, () => false)",
          awaitPromise: true,
          returnByValue: true,
        });
        if (result.value) {
          const { data } = await send<{ data: string }>("Page.captureScreenshot", {
            format: "jpeg",
            quality: 80,
            clip: { x: 0, y: 0, width, height, scale: 1 },
          });
          made.set(p.n, data);
        }
        await browser.send("Target.closeTarget", { targetId });
      } catch (error) {
        console.error("prototype smaller", p.n, error instanceof Error ? error.message : "failed");
      }
    }
  } catch (error) {
    console.error("prototype smaller", error instanceof Error ? error.message : "failed");
  } finally {
    void browser?.close().catch(() => undefined);
  }
  return made;
}
