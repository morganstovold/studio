/** What a page may load while it is drawn: its own styles and pictures, and fonts. Nothing on it can run. */
export const PROTOTYPE_POLICY =
  "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; base-uri 'none'; form-action 'none'";

export interface Measured {
  readonly height: number;
  /** How far the page can be pushed sideways, in pixels. */
  readonly sideways: number;
  readonly missing: readonly string[];
  /** Words that start or end right at the edge of the screen, or beyond it. */
  readonly edge: readonly string[];
  readonly tall: readonly string[];
  /** How much of the opening photo is seen before scrolling, from 0 to 1. */
  readonly opening: number | null;
  readonly headline: boolean;
  /** Pairs of words that lie on top of each other. */
  readonly overlaps: readonly string[];
  /** Words cut off by the box they sit in. */
  readonly cut: readonly string[];
  /** Words with too little contrast against the color behind them. */
  readonly faint: readonly string[];
  /** Pictures shown far larger than they are. */
  readonly blown: readonly string[];
  /** Photos of which less than two fifths can be seen, because their shape does not fit their frame. */
  readonly sliced: readonly string[];
  /** Sections with an empty area larger than a third of the screen. */
  readonly empty: readonly string[];
  /** Buttons whose words do not sit in the middle of them. */
  readonly lopsided?: readonly string[];
  /** Phone numbers broken over two lines. */
  readonly split?: readonly string[];
}

/** Runs inside the drawn page. Waits for its fonts and pictures, then measures. */
export const MEASURE = `(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  // A font stylesheet arrives after the page is set, and until it has, "fonts.ready" is true of a page with no
  // fonts at all. Measured then, the page is drawn in a wider stand-in face: too tall, and with faults it does not have.
  const sheets = [...document.querySelectorAll('link[rel~="stylesheet"]')].map((l) => l.sheet ? 0 : new Promise((done) => { l.addEventListener("load", done, { once: true }); l.addEventListener("error", done, { once: true }); }));
  await Promise.race([Promise.all(sheets), wait(8000)]);
  for (let turn = 0; turn < 3; turn++) {
    void document.body.offsetHeight;
    await Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => 0))]), wait(8000)]);
    await wait(150);
    if (![...document.fonts].some((f) => f.status === "loading")) break;
  }
  await wait(300);
  const W = document.documentElement.clientWidth, H = innerHeight;
  const name = (i) => i.alt.slice(0, 60) || "a picture";
  const within = (el, test) => { for (let e = el; e && e !== document.body; e = e.parentElement) if (test(getComputedStyle(e))) return true; return false; };
  const edge = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode() && edge.size < 6) {
    const node = walk.currentNode, text = node.data.trim(), el = node.parentElement;
    if (text.length < 2 || !el || /^(STYLE|TITLE|DESC)$/i.test(el.tagName) || el.closest("svg")) continue;
    // A running band of words and the giant name at the foot run past the edge on purpose.
    if (el.closest(".ticker,.foot-big")) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    // Skip links and text only for screen readers are moved off the page on purpose, and a row made to scroll may run on.
    if (within(el, (s) => /auto|scroll/.test(s.overflowX) || s.position === "fixed" || (s.position === "absolute" && (parseFloat(s.width) <= 2 || parseFloat(s.left) < -200 || parseFloat(s.top) < -20)) || s.transform !== "none")) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    for (const r of range.getClientRects()) if (r.width > 4 && (r.left < 6 || r.right > W - 2)) { edge.add(text.slice(0, 40)); break; }
  }
  const box = (el) => el.getBoundingClientRect();
  // Every visible line of words, with where it is and what it belongs to.
  const lines = [];
  const again = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (again.nextNode()) {
    const node = again.currentNode, text = node.data.trim(), el = node.parentElement;
    if (text.length < 2 || !el || /^(STYLE|TITLE|DESC)$/i.test(el.tagName) || el.closest("svg")) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (within(el, (s) => s.position === "fixed" || s.position === "sticky" || (s.position === "absolute" && (parseFloat(s.width) <= 2 || parseFloat(s.left) < -200 || parseFloat(s.top) < -20)))) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    const size = parseFloat(getComputedStyle(el).fontSize);
    // Letters fill only the middle of their line, and tight headings have lines that touch on purpose.
    for (const r of range.getClientRects()) if (r.width > 4 && r.height > 4) lines.push({ el, text: text.slice(0, 40), l: r.left, r: r.right, t: (r.top + r.bottom) / 2 - size * 0.33, b: (r.top + r.bottom) / 2 + size * 0.33 });
  }
  const overlaps = new Set(), cut = new Set(), faint = new Set(), empty = new Set();
  lines.sort((a, b) => a.t - b.t);
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length && lines[j].t < lines[i].b && overlaps.size < 5; j++) {
      const a = lines[i], b = lines[j];
      if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 4 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 3) overlaps.add(a.text + " / " + b.text);
    }
  // Words partly under a picture or another box.
  for (const img of document.images) {
    const p = box(img);
    if (p.width < 40 || !img.checkVisibility()) continue;
    for (const a of lines) {
      if (overlaps.size >= 5) break;
      const wide = Math.min(a.r, p.right) - Math.max(a.l, p.left), high = Math.min(a.b, p.bottom) - Math.max(a.t, p.top);
      // Words wholly on a photo are a choice. Words half on it are an accident.
      if (wide > 6 && high > 4 && wide < (a.r - a.l) - 6 && !(img.closest("section, header") ?? img).contains(a.el)) overlaps.add(a.text + " / " + name(img));
    }
  }
  const tone = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const color = (css) => { tone.clearRect(0, 0, 1, 1); tone.fillStyle = "#000"; tone.fillStyle = css; tone.fillRect(0, 0, 1, 1); return tone.getImageData(0, 0, 1, 1).data; };
  const light = (c) => { const v = [c[0], c[1], c[2]].map((x) => { const y = x / 255; return y <= 0.04045 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const seen = new Set();
  for (const { el, text } of lines) {
    if (seen.has(el) || el.closest(".ticker,.foot-big")) continue;
    seen.add(el);
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (/hidden|clip/.test(s.overflowX + s.overflowY) && cut.size < 5) {
        const own = box(e), r = box(el);
        if (own.width > 2 && (r.right > own.right + 3 || r.bottom > own.bottom + 6 || r.left < own.left - 3 || r.top < own.top - 6)) cut.add(text);
      }
    }
    // Behind words that sit on a photo there is no single color to measure.
    if ((el.closest(".over") && W >= 768) || faint.size >= 5) continue;
    let behind = null;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== "none") { behind = undefined; break; }
      const c = color(s.backgroundColor);
      if (c[3] > 250) { behind = c; break; }
      if (c[3] > 5) { behind = undefined; break; }
    }
    if (behind === undefined) continue;
    const s = getComputedStyle(el), a = light(color(s.color)), b = light(behind ?? [255, 255, 255]);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), size = parseFloat(s.fontSize);
    if (ratio < (size >= 24 || (size >= 18.6 && parseInt(s.fontWeight) >= 700) ? 3 : 4.5)) faint.add(text);
  }
  // The largest part of a section, as wide as half the screen, that holds no words and no pictures.
  const things = [...lines.map((a) => ({ t: a.t, b: a.b, l: a.l, r: a.r })), ...[...document.querySelectorAll("img, svg, a, summary")].map((e) => { const r = box(e); return { t: r.top, b: r.bottom, l: r.left, r: r.right }; })];
  for (const part of document.querySelectorAll("section, footer")) {
    const p = box(part);
    if (p.height < 10) continue;
    for (const [l, r] of [[0, W / 2], [W / 2, W]]) {
      let at = p.top;
      const inside = things.filter((x) => x.b > p.top && x.t < p.bottom && x.r > l + 8 && x.l < r - 8).sort((x, y) => x.t - y.t);
      for (const x of [...inside, { t: p.bottom, b: p.bottom }]) { if (x.t - at > H * 0.62) empty.add(part.dataset.section || part.className || "a section"); at = Math.max(at, x.b); }
    }
  }
  const blown = [...document.images].filter((i) => { const r = box(i); return i.naturalWidth && r.width > 60 && Math.max(r.width / i.naturalWidth, r.height / i.naturalHeight) > (W < 1000 || W > 1500 ? 2.1 : 1.75); }).map(name);
  const sliced = [...document.images].filter((i) => { const r = box(i); if (!i.naturalWidth || r.width < 200 || getComputedStyle(i).objectFit !== "cover") return false; const a = r.width / r.height, b = i.naturalWidth / i.naturalHeight; return Math.min(a, b) / Math.max(a, b) < 0.4; }).map(name);
  const h1 = document.querySelector("h1");
  // The opening is wherever the headline is. Some pages build it inside the header.
  const first = h1?.closest("section, header") ?? document.querySelector("section");
  const photo = first && [...first.querySelectorAll("img")].map(box).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const lopsided = new Set();
  for (const b of document.querySelectorAll(".button, button")) {
    if (!b.checkVisibility() || lopsided.size >= 5) continue;
    const range = document.createRange(); range.selectNodeContents(b);
    const o = box(b), i = range.getBoundingClientRect();
    if (o.width < 20 || i.width < 4) continue;
    const up = i.top - o.top, down = o.bottom - i.bottom, left = i.left - o.left, right = o.right - i.right;
    if (Math.abs(up - down) > 6 || Math.min(up, down) < 3 || (getComputedStyle(b, "::after").content === "none" && !b.querySelector("svg") && (Math.abs(left - right) > 10 || Math.min(left, right) < 6))) lopsided.add(b.textContent.trim().slice(0, 40));
  }
  // A phone number broken over two lines reads as two numbers.
  const split = new Set();
  const numbers = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (numbers.nextNode() && split.size < 5) {
    const node = numbers.currentNode, el = node.parentElement;
    if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    for (const found of node.data.matchAll(/\\(?\\d{3}\\)?[ .-]\\d{3}[ .-]\\d{4}/g)) {
      const range = document.createRange(); range.setStart(node, found.index); range.setEnd(node, found.index + found[0].length);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 2).map((r) => Math.round(r.top / 4)));
      if (tops.size > 1) split.add(found[0]);
    }
  }
  return {
    height: Math.ceil(document.documentElement.scrollHeight),
    sideways: Math.max(0, document.documentElement.scrollWidth - W),
    missing: [...document.images].filter((i) => !i.naturalWidth).map(name),
    edge: [...edge],
    tall: [...document.images].filter((i) => box(i).height > H * 1.5).map(name),
    opening: photo && photo.height > 0 ? Math.max(0, Math.min(photo.bottom, H) - Math.max(photo.top, 0)) / Math.min(photo.height, H) : null,
    headline: !h1 || box(h1).bottom <= H,
    overlaps: [...overlaps], cut: [...cut], faint: [...faint], blown, sliced, empty: [...empty], lopsided: [...lopsided], split: [...split],
  };
})()`;

/** Turns measurements into instructions. Only things that are wrong on any page are named. */
export function faultsIn(m: Measured, at: string, phone: boolean): string[] {
  const quoted = (list: readonly string[]) => list.map((one) => `"${one}"`).join(", ");
  const out: string[] = [];
  if (m.sideways > 2) out.push(`${at} the page can be pushed ${m.sideways} pixels sideways. Find what is too wide.`);
  if (m.missing.length) out.push(`${at} these pictures do not show: ${quoted(m.missing)}.`);
  if (m.edge.length)
    out.push(
      `${at} these words touch or cross the edge of the screen: ${quoted(m.edge)}. Give them the page's margin.`,
    );
  if (m.overlaps.length) out.push(`${at} these lie on top of each other: ${quoted(m.overlaps)}. Separate them.`);
  if (m.cut.length) out.push(`${at} these words are cut off by their box: ${quoted(m.cut)}.`);
  if (m.faint.length)
    out.push(`${at} these words are too faint to read: ${quoted(m.faint)}. Reach a contrast of 4.5 to 1.`);
  if (m.blown.length)
    out.push(
      `${at} these pictures are blurry because they are stretched far past their size: ${quoted(m.blown)}. Put a larger picture there, or show these smaller, as in trio or gallery. Keep the layout and its colors when you can.`,
    );
  if (m.sliced.length)
    out.push(
      `${at} these photos are mostly cut away, because their shape does not fit their frame: ${quoted(m.sliced)}. Put a landscape photo in a wide frame and a portrait in a tall one.`,
    );
  if (m.empty.length && !phone)
    out.push(
      `${at} these sections have a large empty area: ${quoted(m.empty)}. Choose a layout that fits the content.`,
    );
  if (m.lopsided?.length)
    out.push(
      `${at} the words in these buttons are off-center or touch the edge: ${quoted(m.lopsided)}. Use the plain button layout and do not restyle it.`,
    );
  if (m.split?.length)
    out.push(
      `${at} these phone numbers break over two lines: ${quoted(m.split)}. Wrap each number in <span class="nowrap">, and shorten the words beside it if the button then runs too wide.`,
    );
  if (m.tall.length) out.push(`${at} these pictures are taller than the screen: ${quoted(m.tall)}. Give them a frame.`);
  if (!phone && m.opening !== null && m.opening < 0.6)
    out.push(`${at} only ${Math.round(m.opening * 100)}% of the opening photo is seen before scrolling. Show more.`);
  if (!m.headline) out.push(`${at} the headline does not fit on the first screen.`);
  return out;
}
