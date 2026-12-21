import { pageText } from "./audit.ts";
import type { Brief } from "./design.ts";
import { escapeHtml as h } from "./format.ts";
import { CALLBAR, MENU, withKit, withoutKit } from "./kit.ts";

/** What we read on an organization's current website before designing a new one. */
export interface Study {
  readonly at: number;
  readonly url: string | null;
  readonly pages: readonly { readonly url: string; readonly title: string; readonly text: string }[];
  readonly colors: readonly string[];
  /** The newest design brief. The real site is built from the same one. */
  readonly brief?: Brief;
  /** The idea of the newest design, in the designer's own words, when one designer made the whole page. */
  readonly concept?: string;
  /** What the newest version cost, step by step. */
  readonly spent?: readonly Step[];
  /** The pictures the designer was given for the newest version. */
  readonly offered?: readonly number[];
  /** When you last went through their photos and said which may be used. */
  readonly photosChecked?: number;
  /** A build that read their site and is waiting for you to choose photos. Nothing has been paid for it yet. */
  readonly held?: { readonly request: string; readonly fresh: boolean };
  /** Set while the judges are looking at a version. */
  readonly judging?: { readonly version: number; readonly since: number };
  /** Why the last judging did not finish. */
  readonly judgeProblem?: string;
  /** What the judges said about each version they were shown, by version number. */
  readonly judged?: Readonly<Record<string, Judging>>;
  /** Set when the newest version was saved without its final check. */
  readonly unfinished?: { readonly version: number; readonly why: string };
}
/** One judge's opinion of a version. */
export interface Opinion {
  readonly judge: string;
  readonly score: number;
  readonly verdict: string;
  readonly keep: string;
  readonly problems: readonly {
    readonly where: string;
    readonly what: string;
    readonly fix: string;
    /** How much it matters. Opinions from before problems were weighed have none. */
    readonly weight?: Weight;
  }[];
}
export type Weight = "fault" | "weakness" | "taste";
/**
 * The score a judge's own list of problems adds up to. Judges asked for a number gave every page a 7, whatever
 * was on it, so the number is worked out from what they found: a fault costs three points, a weakness one, and
 * matters of taste alone leave a 9.
 */
export function scoreOf(problems: readonly { readonly weight?: Weight }[]): number {
  if (!problems.length) return 10;
  const count = (weight: Weight) => problems.filter((one) => one.weight === weight).length;
  return Math.max(1, 9 - 3 * count("fault") - count("weakness"));
}
/** Judging that began longer ago than this has died, and may be started again. */
export const JUDGING_LASTS = 10 * 60_000;
export const isJudging = (study: Pick<Study, "judging"> | null | undefined) =>
  !!study?.judging && Date.now() - study.judging.since < JUDGING_LASTS;
/** A version passes only when every judge gives it at least this much. */
export const PASS = 9;
export interface Judging {
  readonly at: number;
  readonly cents: number;
  readonly passed: boolean;
  readonly opinions: readonly Opinion[];
}
/** The judges' advice as a request for the next revision, the most serious problems first. */
export function adviceFrom(judging: Judging): string {
  const seen = new Set<string>();
  const lines = [...judging.opinions]
    .filter((o) => o.score < PASS)
    .toSorted((a, b) => a.score - b.score)
    .flatMap((o) => o.problems)
    // Taste is not a reason to change a page. Faults come before weaknesses.
    .filter((p) => p.weight !== "taste")
    .toSorted((a, b) => Number(b.weight === "fault") - Number(a.weight === "fault"))
    .filter((p) => !seen.has(p.where + p.fix) && !!seen.add(p.where + p.fix))
    .slice(0, 8)
    .map((p) => `- ${p.where}: ${p.what} ${p.fix}`);
  return lines.length
    ? `Fix these, found by independent reviewers of the page. They have not seen the picture files, so where a fix they name cannot be made with the pictures you have, solve the problem another way, such as taking the photo out or putting another in its place:\n${lines.join("\n")}`
    : "";
}

/**
 * What several judgings add up to, as wishes for a fresh design: what every round liked, and the complaints that
 * kept coming back however the page was patched.
 */
export function lessonsFrom(judged: Readonly<Record<string, Judging>>): string {
  const rounds = Object.values(judged).toSorted((a, b) => b.at - a.at);
  const newest = rounds[0];
  if (!newest) return "";
  const keep = [...new Set(newest.opinions.map((o) => o.keep))];
  const seen = new Set<string>();
  const avoid = rounds
    .slice(0, 3)
    .flatMap((round) => round.opinions.flatMap((o) => o.problems))
    .filter((p) => !seen.has(p.where) && !!seen.add(p.where))
    .slice(0, 10)
    .map((p) => `- ${p.what}`);
  return `Reviewers of the earlier versions liked this, so keep it:\n${keep.map((k) => `- ${k}`).join("\n")}\n\nThey kept finding these faults, so design them out from the start instead of patching:\n${avoid.join("\n")}\n\nChoose every photo by looking at it, show each one only once, and build the page around the three or four strongest.`;
}

/** One paid step of a design. */
export interface Step {
  readonly step: string;
  readonly model: string;
  readonly cents: number;
  readonly read: number;
  readonly written: number;
}
export interface PictureInfo {
  readonly n: number;
  readonly kind: "logo" | "photo" | "stock";
  readonly type: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly from: string;
  /** You said not to use this one. */
  readonly off?: boolean;
  /** Stock photos only: who took it, where it came from and the section it was found for. */
  readonly by?: string;
  readonly source?: string;
  readonly section?: string;
}

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(1)
    .find((v) => v !== undefined);
const absolute = (url: string | undefined, base: string) => {
  try {
    const full = new URL((url ?? "").replaceAll("&amp;", "&").trim(), base);
    return /^https?:$/.test(full.protocol) ? full : undefined;
  } catch {
    return undefined;
  }
};

// "index.html" is the front page again under another name.
const plain = (path: string) => path.replace(/\/(index|default|home)\.(html?|php|aspx?)$/i, "/");

/** The inner pages that say the most about an organization, best first. */
export function pagesWorthReading(html: string, base: string, most = 5): string[] {
  const home = new URL(base);
  const found = new Map<string, number>();
  const ORDER =
    /(about|who-we|our-story|history)|(service|what-we|program|product|menu|practice|treatment|class|capabilit)|(team|staff|doctor|people)|(testimonial|review|project|gallery|portfolio)|(contact|location|hours|visit)/i;
  for (const [tag, says] of [...html.matchAll(/<(?:a|frame|area)\b[^>]*>(?:([\s\S]*?)<\/a>)?/gi)].map(
    (m) => [m[0].slice(0, 600), m[1] ?? ""] as const,
  )) {
    const url = absolute(attribute(tag, "href") ?? attribute(tag, "src"), base);
    if (!url || url.hostname.replace(/^www\./, "") !== home.hostname.replace(/^www\./, "")) continue;
    if (
      /\.(pdf|jpe?g|png|gif|docx?|zip|mp4|ics)$/i.test(url.pathname) ||
      /login|cart|checkout|privacy|terms/i.test(url.pathname)
    )
      continue;
    url.hash = "";
    if (plain(url.pathname) === plain(home.pathname) && url.search === home.search) continue;
    const group = ORDER.exec(`${url.pathname} ${pageText(says)}`);
    const rank = /<frame/i.test(tag) ? 0 : group ? group.slice(1).findIndex(Boolean) + 1 : 9;
    if (!found.has(url.href) || found.get(url.href)! > rank) found.set(url.href, rank);
  }
  // One of each kind first, so five services pages do not crowd out the story and the contact details.
  const seen = new Map<number, number>();
  return [...found]
    .map(([url, rank]) => {
      const nth = seen.get(rank) ?? 0;
      seen.set(rank, nth + 1);
      return { url, at: rank + nth * 10 };
    })
    .toSorted((a, b) => a.at - b.at)
    .slice(0, most)
    .map((p) => p.url);
}

/** Pictures on a page that are worth reusing, the logo first. */
export function picturesIn(html: string, base: string): { url: string; alt: string; logo: boolean }[] {
  const out = new Map<string, { url: string; alt: string; logo: boolean }>();
  const add = (raw: string | undefined, alt: string, logo: boolean) => {
    const url = absolute(raw, base);
    if (
      !url ||
      /spacer|pixel|blank\.|badge|facebook|twitter|instagram|yelp|loading|captcha|counter|gravatar|\/icons?\//i.test(
        url.href,
      )
    )
      return;
    if (!out.has(url.href)) out.set(url.href, { url: url.href, alt: alt.slice(0, 160), logo });
  };
  // A small picture that opens a bigger one: take the bigger one and leave the small one out.
  const small = new Set<string>();
  for (const [, tag, inside] of html.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)) {
    const big = absolute(attribute(tag!, "href"), base);
    if (!big || !/\.(jpe?g|png|webp)$/i.test(big.pathname)) continue;
    const thumb = /<img\b[^>]*>/i.exec(inside ?? "")?.[0];
    const shown = thumb && absolute(attribute(thumb, "src"), base);
    if (shown) small.add(shown.href);
    add(big.href, (thumb && attribute(thumb, "alt")) || "", false);
  }
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const alt = attribute(tag, "alt") ?? "";
    const set = (attribute(tag, "srcset") ?? attribute(tag, "data-srcset") ?? "")
      .split(/,\s+/)
      .map((one) => one.trim().split(/\s+/))
      .filter(([url, size]) => url && /^\d+w$/.test(size ?? ""))
      .toSorted((a, b) => Number.parseInt(b[1]!, 10) - Number.parseInt(a[1]!, 10))
      // The largest that is still a sensible size to send.
      .find(([, size]) => Number.parseInt(size!, 10) <= 2000)?.[0];
    const src = [set, attribute(tag, "data-src"), attribute(tag, "data-lazy-src"), attribute(tag, "src")].find(
      (one) => one && !one.startsWith("data:"),
    );
    if (small.has(absolute(src, base)?.href ?? "")) continue;
    add(src, alt, /logo/i.test(tag));
  }
  for (const [tag] of html.matchAll(/<meta\b[^>]+og:image["'][^>]*>/gi)) add(attribute(tag, "content"), "", false);
  for (const [, url] of html.matchAll(/background(?:-image)?\s*:[^;"']*url\(["']?([^"')]+)/gi)) add(url, "", false);
  return [...out.values()].toSorted((a, b) => Number(b.logo) - Number(a.logo));
}

/** The colors a site uses most, leaving out white, black and grays. */
export function colorsIn(css: string): string[] {
  const seen = new Map<string, number>();
  const note = (r: number, g: number, b: number) => {
    if (Math.max(r, g, b) - Math.min(r, g, b) < 28) return;
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    seen.set(hex, (seen.get(hex) ?? 0) + 1);
  };
  for (const [, hex] of css.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const full = hex!.length === 3 ? [...hex!].map((c) => c + c).join("") : hex!;
    note(
      Number.parseInt(full.slice(0, 2), 16),
      Number.parseInt(full.slice(2, 4), 16),
      Number.parseInt(full.slice(4, 6), 16),
    );
  }
  for (const [, r, g, b] of css.matchAll(/rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/gi))
    if (Math.max(Number(r), Number(g), Number(b)) <= 255) note(Number(r), Number(g), Number(b));
  return [...seen]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([hex]) => hex);
}

/** Reads the type and size from the first bytes. A wrong file name or header cannot fool it. */
export function pictureSize(b: Uint8Array): { type: string; width: number; height: number } | undefined {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const says = (at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
  if (b.length < 30) return undefined;
  if (b[0] === 0x89 && says(1, "PNG"))
    return { type: "image/png", width: view.getUint32(16), height: view.getUint32(20) };
  if (says(0, "GIF8")) return { type: "image/gif", width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (says(0, "RIFF") && says(8, "WEBP")) {
    const type = "image/webp";
    if (says(12, "VP8X"))
      return {
        type,
        width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)),
        height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)),
      };
    if (says(12, "VP8L")) {
      const bits = view.getUint32(21, true);
      return { type, width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return { type, width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) {
        at++;
        continue;
      }
      const marker = b[at + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { type: "image/jpeg", height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
      at += marker === 0xff ? 1 : marker >= 0xd0 && marker <= 0xd9 ? 2 : 2 + view.getUint16(at + 2);
    }
  }
  return undefined;
}

/** Takes out everything a still page has no use for. The page's own rules block these too. */
export function tidy(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, "")
    .replace(/<(iframe|object|embed|applet|audio|video)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(?:iframe|object|embed|applet|base)\b[^>]*>/gi, "")
    .replace(/<meta[^>]+http-equiv[^>]*>/gi, "")
    .replace(/<link\b[^>]*>/gi, (tag) =>
      /^https:\/\/fonts\.(googleapis|gstatic)\.com(\/|$)/i.test(attribute(tag, "href") ?? "") ? tag : "",
    )
    .replace(/<[a-z][^>]*>/gi, (tag) =>
      tag
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(
          /(\s(?:href|src|action|formaction|xlink:href)\s*=\s*["']?)\s*(?:javascript|vbscript):[^"'>\s]*/gi,
          "$1#",
        ),
    )
    .replace(/<img\b[^>]*>/gi, (tag) =>
      /^(image-\d+|data:image\/)/i.test(attribute(tag, "src") ?? "")
        ? // A height written on the picture beats the crop set in the styles and stretches it to full size.
          tag.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        : "",
    )
    .trim();
}

/** Splits the answer into the page and the notes after it. */
export function readAnswer(text: string): { html: string; summary: string; missing: string[] } | undefined {
  const start = text.search(/<!doctype html/i);
  const end = text.search(/<\/html\s*>/i);
  if (start < 0 || end < start) return undefined;
  const html = `${text.slice(start, end)}</html>`;
  let summary = "";
  let missing: string[] = [];
  const notes = /<notes>([\s\S]*?)<\/notes>/i.exec(text.slice(end))?.[1];
  try {
    const read = JSON.parse(notes ?? "{}") as { summary?: unknown; missing?: unknown };
    if (typeof read.summary === "string") summary = read.summary.slice(0, 600);
    if (Array.isArray(read.missing))
      missing = read.missing
        .filter((m): m is string => typeof m === "string")
        .map((m) => m.slice(0, 200))
        .slice(0, 12);
  } catch {
    // The page matters. Without its notes it is still worth keeping.
  }
  return { html: withKit(tidy(html)), summary, missing };
}

/** Applies small changes. Each piece of text to replace must be there exactly once, or nothing changes. */
export function applyEdits(
  html: string,
  edits: readonly { find: string; replace: string }[],
): { html: string } | { problem: string } {
  // Claude reads the page without the shared layouts, so a change can only touch the page itself.
  let now = withoutKit(html);
  const kit = now !== html;
  for (const { find, replace } of edits) {
    const parts = find ? now.split(find).length - 1 : 0;
    if (parts !== 1)
      return { problem: `This text appears ${parts} times, and it must appear exactly once: ${find.slice(0, 200)}` };
    const at = now.indexOf(find);
    now = now.slice(0, at) + replace + now.slice(at + find.length);
  }
  const clean = tidy(now);
  if (!/<body\b/i.test(clean) || !/<\/html>/i.test(clean)) return { problem: "The page was cut off." };
  return { html: kit ? withKit(clean) : clean };
}

/** A whole section put in, replaced, moved or taken out. */
export interface SectionChange {
  readonly name: string;
  /** The whole element, or nothing to take the section out. */
  readonly html: string;
  /** The section it comes after, or "top" for first. Left out, it stays where it is. */
  readonly after?: string | undefined;
}

/** Where a section starts and ends in the page. */
function sectionAt(page: string, name: string): { start: number; end: number } | undefined {
  if (!/^[\w-]+$/.test(name)) return undefined;
  const open = new RegExp(`<(section|footer|div)\\b[^>]*\\bdata-section\\s*=\\s*["']${name}["'][^>]*>`, "i").exec(page);
  if (!open) return undefined;
  const each = new RegExp(`<(/?)${open[1]!}\\b[^>]*>`, "gi");
  each.lastIndex = open.index;
  let depth = 0;
  for (let tag = each.exec(page); tag; tag = each.exec(page)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) return { start: open.index, end: tag.index + tag[0].length };
  }
  return undefined;
}

/**
 * Changes a page in large pieces and small ones: whole sections first, then exact replacements. Nothing changes
 * unless every piece fits.
 */
export function applyChange(
  html: string,
  sections: readonly SectionChange[],
  edits: readonly { find: string; replace: string }[],
): { html: string } | { problem: string } {
  let now = html;
  for (const { name, html: piece, after } of sections) {
    const at = sectionAt(now, name);
    if (!piece.trim()) {
      if (!at) return { problem: `There is no section named "${name}" to take out.` };
      now = now.slice(0, at.start) + now.slice(at.end);
      continue;
    }
    if (!new RegExp(`\\bdata-section\\s*=\\s*["']${name}["']`).test(piece))
      return { problem: `The new "${name}" section must be one element that carries data-section="${name}".` };
    if (at && after === undefined) {
      now = now.slice(0, at.start) + piece + now.slice(at.end);
      continue;
    }
    if (after === undefined)
      return { problem: `"${name}" is a new section, so say which section it comes after, or "top".` };
    if (at) now = now.slice(0, at.start) + now.slice(at.end);
    const main = /<main\b[^>]*>/i.exec(now);
    const before = after === "top" ? main && main.index + main[0].length : sectionAt(now, after)?.end;
    if (before === undefined || before === null)
      return { problem: `There is no section named "${after}" to put "${name}" after.` };
    now = `${now.slice(0, before)}\n${piece}${now.slice(before)}`;
  }
  if (edits.length) return applyEdits(now, edits);
  const clean = tidy(withoutKit(now));
  if (!/<body\b/i.test(clean) || !/<\/html>/i.test(clean)) return { problem: "The page was cut off." };
  return { html: now === withoutKit(now) ? clean : withKit(clean) };
}

/** Points the pictures at our copies. `base` is the page's own address. */
export const withPictures = (html: string, base: string) =>
  html
    .replace(/(\ssrc\s*=\s*["']?)image-(\d+)/gi, `$1${base}/i/$2`)
    .replace(/url\(\s*(["']?)image-(\d+)\1\s*\)/gi, `url("${base}/i/$2")`);

/** Who took a sample photo, as plain words. Empty for the client's own pictures. */
export const photoCredit = (p: PictureInfo): string =>
  p.kind === "stock" && (p.by || p.source)
    ? `Sample photo${p.by ? ` by ${p.by}` : ""}${p.source ? ` on ${p.source}` : ""}`
    : "";

/** Puts each sample photo's credit on the picture itself, where pointing at it shows it. */
const credited = (html: string, pictures: readonly PictureInfo[]) =>
  html.replace(/<img\b[^>]*\bsrc\s*=\s*["']?image-(\d+)\b[^>]*>/gi, (tag, n) => {
    const credit = photoCredit(pictures.find((p) => p.n === Number(n)) ?? ({} as PictureInfo));
    return credit && !/\stitle\s*=/i.test(tag) ? tag.replace(/^<img/i, `<img title="${h(credit)}"`) : tag;
  });

/** The finished page, marked as a concept in words the design cannot remove. */
export function renderPrototype(
  html: string,
  input: { by: string; name: string; base: string; pictures?: readonly PictureInfo[] },
): string {
  const note = `<div style="all:initial;display:block;box-sizing:border-box;width:100%;background:#16201c;color:#fff;font:13px/1.5 system-ui,sans-serif;text-align:center;padding:9px 16px">A website concept by ${h(input.by)}. This is not the official website of ${h(input.name)}.</div>`;
  const page = withPictures(credited(html, input.pictures ?? []), input.base)
    .replace(/<head\b[^>]*>/i, (tag) => `${tag}<meta name="robots" content="noindex, nofollow, noarchive">`)
    // A page saved when the call button was a full bar gets today's smaller one.
    .replace(/<\/head>/i, (end) => (/class=["'][^"']*\bcallbar\b/.test(html) ? `<style>${CALLBAR}</style>${end}` : end))
    // A page saved with the old drop-down menu, or one that styled the menu itself, gets today's drawer.
    .replace(/<\/head>/i, (end) => (/class=["'][^"']*\bmenu\b/.test(html) ? `<style>${MENU}</style>${end}` : end))
    .replace(/<body\b[^>]*>/i, (tag) => `${tag}${note}`);
  return page.includes(note) ? page : `${note}${page}`;
}

/** No scripts, no forms, no cookies of ours, and nothing from elsewhere except fonts. */
// Keeping its own origin lets its pictures load. It stays harmless because nothing on it can run.
export const PROTOTYPE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy":
    "sandbox allow-popups allow-same-origin; default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "cache-control": "private, no-store",
};
