/**
 * Bringing a client's old articles, projects, events and sponsors into the editor. A site's workup carries them over
 * as HTML in the same few shapes doc.ts writes; this file reads that HTML back into the editor's own document, so an
 * article from the old site can be edited like one written here. It is doc.ts run backwards: a tag it does not
 * recognise is left out, as it would be on the way to a site. The end of the file reads a site's content.json: what
 * it holds of each kind, the pictures those need, and the order they are brought in.
 */
import type { Doc, DocAttrs, DocNode, DocValue, Picture } from "../db/schema.ts";
import { type Fact, isPicture, safeHref } from "./doc.ts";

type DocMark = { type: string; attrs?: DocAttrs };

interface El {
  tag: string;
  attrs: Record<string, string>;
  children: (El | string)[];
}

const VOID = new Set(["img", "br", "hr"]);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return NAMED[name.toLowerCase()] ?? whole;
    const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** The HTML as a tree. Forgiving: a tag closed out of turn closes back to the nearest one of its name. */
function parse(html: string): El {
  const root: El = { tag: "", attrs: {}, children: [] };
  const open: El[] = [root];
  const token = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+|<)/g;
  for (const found of html.matchAll(token)) {
    const [, closing, name, rest, text] = found;
    const top = open.at(-1)!;
    if (text !== undefined) {
      top.children.push(plain(text));
      continue;
    }
    if (!name) continue;
    const tag = name.toLowerCase();
    if (closing) {
      const at = open.findLastIndex((one) => one.tag === tag);
      if (at > 0) open.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, key, double, single] of (rest ?? "").matchAll(/([a-zA-Z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g))
      if (key) attrs[key.toLowerCase()] = plain(double ?? single ?? "");
    const el: El = { tag, attrs, children: [] };
    top.children.push(el);
    if (!VOID.has(tag) && !(rest ?? "").trimEnd().endsWith("/")) open.push(el);
  }
  return root;
}

const isEl = (node: El | string): node is El => typeof node !== "string";
const els = (el: El, tag?: string) => el.children.filter(isEl).filter((one) => !tag || one.tag === tag);
const has = (el: El, name: string) => (el.attrs.class ?? "").split(/\s+/).includes(name);
const textOf = (node: El | string): string => (isEl(node) ? node.children.map(textOf).join("") : node);
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const find = (el: El, tag: string): El | undefined => {
  for (const child of els(el)) {
    if (child.tag === tag) return child;
    const deeper = find(child, tag);
    if (deeper) return deeper;
  }
  return undefined;
};

const BLOCKS = new Set(["p", "h1", "h2", "h3", "h4", "ul", "ol", "blockquote", "hr", "figure", "div", "dl"]);

/**
 * The words of a paragraph or a heading, with their bold, italic and links. doc.ts wraps a word in its marks first to
 * last, so the innermost tag is the first mark.
 */
function inline(nodes: (El | string)[], marks: DocMark[] = []): DocNode[] {
  const out: DocNode[] = [];
  for (const node of nodes) {
    if (!isEl(node)) {
      const text = node.replace(/\s+/g, " ");
      if (text) out.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
    } else if (node.tag === "br") out.push({ type: "hardBreak" });
    else if (node.tag === "strong" || node.tag === "b")
      out.push(...inline(node.children, [{ type: "bold" }, ...marks]));
    else if (node.tag === "em" || node.tag === "i") out.push(...inline(node.children, [{ type: "italic" }, ...marks]));
    else if (node.tag === "a") {
      const href = safeHref(node.attrs.href);
      out.push(...inline(node.children, href ? [{ type: "link", attrs: { href } }, ...marks] : marks));
    } else out.push(...inline(node.children, marks));
  }
  return out;
}

/** Spaces at the two ends of a run of words belong to the HTML's layout, not to the words. */
function trimmed(nodes: DocNode[]): DocNode[] {
  const out = nodes.map((node) => ({ ...node }));
  while (out[0]?.type === "text" && !(out[0].text = out[0].text!.replace(/^\s+/, ""))) out.shift();
  while (out.at(-1)?.type === "text" && !(out.at(-1)!.text = out.at(-1)!.text!.replace(/\s+$/, ""))) out.pop();
  return out;
}

export type Pick = (oldId: string) => Picture | null | undefined;

/** The old site's name for a picture, read from the address of any of its files: /media/<name>/<width>.webp. */
const nameIn = (address: string | undefined) => /\/media\/([A-Za-z0-9_-]+)\/\d+\.webp/.exec(address ?? "")?.[1];

function pictureOf(figure: El, pick: Pick, label = false): Picture | null {
  const img = figure.tag === "img" ? figure : find(figure, "img");
  const name = nameIn(img?.attrs.src) ?? nameIn(img?.attrs.srcset);
  const found = name ? pick(name) : null;
  if (!img || !found || !isPicture(found)) return null;
  const caption = find(figure, "figcaption");
  // "Before" and "After" are written by the section, not by a person: they are not part of the caption.
  const said = caption
    ? tidy(
        (label ? caption.children.filter((one) => !isEl(one) || one.tag !== "strong") : caption.children)
          .map(textOf)
          .join(""),
      )
    : "";
  return { ...found, alt: img.attrs.alt ?? "", ...(said ? { caption: said } : {}) };
}

function blocks(nodes: (El | string)[], pick: Pick): DocNode[] {
  const out: DocNode[] = [];
  // Words that sit outside any paragraph are gathered into one.
  let loose: (El | string)[] = [];
  const flush = () => {
    const content = trimmed(inline(loose));
    if (content.length) out.push({ type: "paragraph", content });
    loose = [];
  };
  for (const node of nodes) {
    if (!isEl(node) || !BLOCKS.has(node.tag)) {
      loose.push(node);
      continue;
    }
    flush();
    out.push(...block(node, pick));
  }
  flush();
  return out;
}

function block(el: El, pick: Pick): DocNode[] {
  const words = () => trimmed(inline(el.children));
  switch (el.tag) {
    case "p": {
      const link = has(el, "action") ? find(el, "a") : undefined;
      const href = link && safeHref(link.attrs.href);
      if (link && href) return [{ type: "action", attrs: { label: tidy(textOf(link)), href } }];
      const content = words();
      return content.length ? [{ type: "paragraph", content }] : [];
    }
    case "h1":
    case "h2":
    case "h3":
    case "h4": {
      const content = words();
      // A body has no h1: the page's title is its one h1, so the largest heading here is the second level.
      return content.length
        ? [{ type: "heading", attrs: { level: el.tag === "h3" || el.tag === "h4" ? 3 : 2 }, content }]
        : [];
    }
    case "ul":
    case "ol": {
      const items = els(el, "li")
        .map((li) => ({ type: "listItem", content: blocks(li.children, pick) }))
        .filter((li) => li.content.length);
      return items.length ? [{ type: el.tag === "ul" ? "bulletList" : "orderedList", content: items }] : [];
    }
    case "blockquote": {
      const content = blocks(el.children, pick);
      return content.length ? [{ type: "blockquote", content }] : [];
    }
    case "hr":
      return [{ type: "horizontalRule" }];
    case "figure": {
      if (has(el, "quote")) {
        const quote = find(el, "blockquote");
        const lines = quote ? els(quote, "p").map((p) => tidy(textOf(p))) : [];
        const text = (lines.length ? lines : [tidy(quote ? textOf(quote) : "")]).filter(Boolean).join("\n");
        const caption = find(el, "figcaption");
        return text ? [{ type: "pullQuote", attrs: { text, name: caption ? tidy(textOf(caption)) : "" } }] : [];
      }
      const found = pictureOf(el, pick);
      if (!found) return [];
      const size = has(el, "full") ? "full" : has(el, "wide") ? "wide" : undefined;
      return [{ type: "picture", attrs: { ...(found as unknown as DocAttrs), ...(size ? { size } : {}) } }];
    }
    case "dl": {
      const items: Fact[] = [];
      const labels: El[] = [];
      const walk = (node: El) => {
        for (const child of els(node)) {
          if (child.tag === "dt") labels.push(child);
          else if (child.tag === "dd") {
            const label = labels.shift();
            if (label) items.push({ label: tidy(textOf(label)), value: tidy(textOf(child)) });
          } else walk(child);
        }
      };
      walk(el);
      const kept = items.filter((one) => one.label && one.value);
      return kept.length ? [{ type: "facts", attrs: { items: kept as unknown as DocValue } }] : [];
    }
    case "div": {
      if (has(el, "split")) {
        const figure = els(el).find((one) => one.tag === "figure");
        const found = figure ? pictureOf(figure, pick) : null;
        const content = blocks(els(el).find((one) => one.tag === "div")?.children ?? [], pick);
        if (!found) return content;
        return [
          {
            type: "split",
            attrs: { picture: found as unknown as DocValue, flip: has(el, "flip") },
            content: content.length ? content : [{ type: "paragraph" }],
          },
        ];
      }
      if (has(el, "photos")) {
        const compare = has(el, "compare");
        const pictures = els(el, "figure").flatMap((figure) => pictureOf(figure, pick, compare) ?? []);
        return pictures.length
          ? [
              {
                type: "photos",
                attrs: { pictures: pictures as unknown as DocValue, ...(compare ? { compare: true } : {}) },
              },
            ]
          : [];
      }
      if (has(el, "note")) {
        const content = blocks(el.children, pick);
        return content.length ? [{ type: "note", content }] : [];
      }
      if (has(el, "video")) {
        const url = find(el, "iframe")?.attrs.src;
        return url ? [{ type: "video", attrs: { url } }] : [];
      }
      // A plain wrapper: what it holds is kept.
      return blocks(el.children, pick);
    }
    default:
      return [];
  }
}

/** A body carried over from an old site, as the editor's document. `pick` gives the picture kept for an old name. */
export function fromHtml(html: string, pick: Pick): Doc {
  const content = blocks(parse(html).children, pick);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** The old names of every picture a body shows, each once, in order. */
export function namesIn(html: string): string[] {
  const names = new Set<string>();
  for (const found of html.matchAll(/<img\b[^>]*>/gi)) {
    const name = nameIn(/\ssrc="([^"]*)"/i.exec(found[0])?.[1]) ?? nameIn(found[0]);
    if (name) names.add(name);
  }
  return [...names];
}

// ── A site's content.json ────────────────────────────────────────────────────────────────────────────────────────

export interface OldPicture {
  id: string;
  width: number;
  height: number;
  widths: number[];
  alt?: string;
  caption?: string;
}

/** One entry of any kind, as the file writes it. Each kind uses the fields it has. */
export interface OldEntry {
  slug: string;
  title: string;
  summary?: string | null;
  body?: string | null;
  cover?: OldPicture | null;
  author?: string | null;
  town?: string | null;
  year?: string | null;
  kind?: string | null;
  position?: number | null;
  photos?: OldPicture[] | null;
  /** An event's days, hours and place. */
  startsOn?: string | null;
  endsOn?: string | null;
  time?: string | null;
  place?: string | null;
  address?: string | null;
  /** An event's sign-up page, or a sponsor's own website. */
  link?: string | null;
  linkLabel?: string | null;
  /** A sponsor's logo, group and few words. */
  logo?: OldPicture | null;
  tier?: string | null;
  note?: string | null;
  /** Thousandths of a second, or whole seconds: a site reads either, and so does `oldDate`. */
  publishedAt: number;
}

export type OldKind = "post" | "album" | "event" | "sponsor";
export const OLD_LISTS = { post: "posts", album: "albums", event: "events", sponsor: "sponsors" } as const;
export const OLD_KINDS = Object.keys(OLD_LISTS) as OldKind[];
export type OldContent = Record<(typeof OLD_LISTS)[OldKind], OldEntry[]>;

/** A date of the file in thousandths of a second. A site takes a number this small to be whole seconds. */
export const oldDate = (time: number) => (time < 100_000_000_000 ? time * 1000 : time);

/** What a chosen file holds of each kind, or nothing when it is not a site's content.json. */
export function oldContent(found: unknown): OldContent | null {
  const file = (found ?? {}) as Partial<Record<string, unknown>>;
  const list = (kind: OldKind) => (Array.isArray(file[OLD_LISTS[kind]]) ? (file[OLD_LISTS[kind]] as OldEntry[]) : []);
  if (!OLD_KINDS.some((kind) => Array.isArray(file[OLD_LISTS[kind]]))) return null;
  return { posts: list("post"), albums: list("album"), events: list("event"), sponsors: list("sponsor") };
}

/** The old names of every picture an entry needs: its cover or logo, its photos and the ones in its body. */
export const oldPictures = (old: OldEntry): string[] => [
  ...new Set([
    ...(old.cover ? [old.cover.id] : []),
    ...(old.logo ? [old.logo.id] : []),
    ...(old.photos ?? []).map((p) => p.id),
    ...namesIn(old.body ?? ""),
  ]),
];

/** Every picture the entries describe, by its old name. A body names its pictures only by address, so its sizes are read from there. */
export function picturesOf(entries: OldEntry[]): Map<string, OldPicture> {
  const all = new Map<string, OldPicture>();
  for (const entry of entries) {
    for (const one of [entry.cover, entry.logo, ...(entry.photos ?? [])]) if (one) all.set(one.id, one);
    for (const tag of (entry.body ?? "").match(/<img\b[^>]*>/gi) ?? []) {
      const id = namesIn(tag)[0];
      if (!id || all.has(id)) continue;
      const widths = [...tag.matchAll(/\/media\/[A-Za-z0-9_-]+\/(\d+)\.webp/g)].map((found) => Number(found[1]));
      const width = Number(/\swidth="(\d+)"/.exec(tag)?.[1]);
      const height = Number(/\sheight="(\d+)"/.exec(tag)?.[1]);
      if (widths.length && width && height) all.set(id, { id, width, height, widths: [...new Set(widths)] });
    }
  }
  return all;
}

/**
 * What to bring from a file into a site that has `has` switched on: the entries in the order they are brought, the
 * pictures they need, and how many of each kind are left out because the site has no page for them.
 */
export function bringPlan(file: OldContent, has: Partial<Record<(typeof OLD_LISTS)[OldKind], unknown>>) {
  const of = (kind: OldKind) => (has[OLD_LISTS[kind]] ? file[OLD_LISTS[kind]].map((entry) => ({ kind, entry })) : []);
  const entries = [
    // Oldest first, so the newest ends up newest in every list that goes by when a thing was added.
    ...[...of("post"), ...of("album"), ...of("event")].toSorted(
      (a, b) => oldDate(a.entry.publishedAt) - oldDate(b.entry.publishedAt),
    ),
    // Sponsors as the file lists them, so the order on the page is the order they are added in.
    ...of("sponsor"),
  ];
  const skipped = OLD_KINDS.filter((kind) => !has[OLD_LISTS[kind]] && file[OLD_LISTS[kind]].length).map((kind) => ({
    kind,
    count: file[OLD_LISTS[kind]].length,
  }));
  return { entries, pictures: picturesOf(entries.map((one) => one.entry)), skipped };
}
