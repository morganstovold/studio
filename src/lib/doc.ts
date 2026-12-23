/**
 * A post or album body. The editor keeps it as a document of known parts (paragraphs, headings, lists, quotes,
 * pictures, and the sections below), never as HTML, so what reaches a client's site is only ever what this file
 * writes: nothing a person typed or pasted can become a tag or a script.
 *
 * A section is a fixed shape a person fills in. Each is written as plain elements with one of a short list of class
 * names, which every client site styles its own way (the list is kept in step with the site frame's prose.ts):
 *
 *   picture   a photo: normal, "wide" or "full"          split    a photo beside text, "flip" for photo on the right
 *   photos    two to four photos in a row, or a grid     compare  before and after
 *   pullQuote words someone said, and who                note     a box that stands out
 *   facts     label and value pairs                      action   a button that goes somewhere
 *   video     a YouTube or Vimeo video
 */
import type { Doc, DocAttrs, DocNode, DocValue, Picture } from "../db/schema.ts";

export const EMPTY: Doc = { type: "doc", content: [{ type: "paragraph" }] };

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** A link a visitor may be sent to: a web page, an email address or a phone number, or a page of the same site. */
export function safeHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (/^\/(?!\/)/.test(href) || href.startsWith("#")) return href;
  return /^(https?:\/\/|mailto:|tel:)/i.test(href) ? href : null;
}

export function isPicture(value: unknown): value is Picture {
  const p = value as Picture | null;
  return (
    !!p &&
    typeof p === "object" &&
    typeof p.id === "string" &&
    /^[\w-]{8,64}$/.test(p.id) &&
    Number.isInteger(p.width) &&
    Number.isInteger(p.height) &&
    p.width > 0 &&
    p.height > 0 &&
    Array.isArray(p.widths) &&
    p.widths.length > 0 &&
    p.widths.every((w) => Number.isInteger(w) && w > 0)
  );
}

/** The addresses of a picture's files. `base` is "/media" on a client's site and Studio's own address in the editor. */
export const pictureSrc = (base: string, p: Picture, width = p.widths.at(-1)!) => `${base}/${p.id}/${width}.webp`;
export const pictureSet = (base: string, p: Picture) =>
  p.widths.map((width) => `${pictureSrc(base, p, width)} ${width}w`).join(", ");

/** How wide a picture is drawn, so a browser fetches a file no larger than it needs. */
const SIZES = {
  normal: "(min-width: 48rem) 44rem, 100vw",
  wide: "(min-width: 64rem) 58rem, 100vw",
  full: "(min-width: 76rem) 72rem, 100vw",
  split: "(min-width: 76rem) 36rem, (min-width: 48rem) 50vw, 100vw",
  row: (count: number) =>
    count <= 2
      ? "(min-width: 76rem) 36rem, 50vw"
      : count === 3
        ? "(min-width: 76rem) 24rem, (min-width: 48rem) 33vw, 100vw"
        : "(min-width: 76rem) 18rem, (min-width: 48rem) 25vw, 50vw",
};

function picture(base: string, p: Picture, how: { size?: string; sizes?: string; label?: string } = {}): string {
  const img = `<img src="${pictureSrc(base, p)}" srcset="${pictureSet(base, p)}" sizes="${how.sizes ?? SIZES.normal}" width="${p.width}" height="${p.height}" alt="${escape(p.alt ?? "")}" loading="lazy" decoding="async">`;
  const words = [how.label ? `<strong>${escape(how.label)}</strong>` : "", p.caption ? escape(p.caption) : ""]
    .filter(Boolean)
    .join(" ");
  return `<figure${how.size ? ` class="${how.size}"` : ""}>${img}${words ? `<figcaption>${words}</figcaption>` : ""}</figure>`;
}

const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");
export const picturesOf = (value: unknown): Picture[] => (Array.isArray(value) ? value.filter(isPicture) : []);
export interface Fact {
  label: string;
  value: string;
}
export const factsOf = (value: unknown): Fact[] =>
  (Array.isArray(value) ? value : [])
    .map((one) => ({ label: words((one as Fact | null)?.label), value: words((one as Fact | null)?.value) }))
    .filter((one) => one.label && one.value);

/**
 * A video a page may show: the address someone pasted, as the player's own address. Only YouTube and Vimeo, and
 * YouTube from the address that sets no cookies until it is played.
 */
export function videoOf(value: unknown): { src: string; title: string } | null {
  let url: URL;
  try {
    url = new URL(words(value));
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    const id =
      host === "youtu.be"
        ? parts[0]
        : parts[0] === "watch"
          ? url.searchParams.get("v")
          : ["embed", "shorts", "live"].includes(parts[0] ?? "")
            ? parts[1]
            : null;
    return id && /^[\w-]{11}$/.test(id)
      ? { src: `https://www.youtube-nocookie.com/embed/${id}`, title: "YouTube video" }
      : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = parts.findLast((part) => /^\d{6,12}$/.test(part));
    return id ? { src: `https://player.vimeo.com/video/${id}`, title: "Vimeo video" } : null;
  }
  return null;
}

function inline(node: DocNode): string {
  if (node.type === "hardBreak") return "<br>";
  if (node.type !== "text" || !node.text) return "";
  let html = escape(node.text);
  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") html = `<strong>${html}</strong>`;
    else if (mark.type === "italic") html = `<em>${html}</em>`;
    else if (mark.type === "link") {
      const href = safeHref(mark.attrs?.href);
      if (!href) continue;
      // A link to somewhere else opens there without handing over which page it came from.
      const outside = /^https?:/i.test(href);
      html = `<a href="${escape(href)}"${outside ? ' rel="noopener noreferrer"' : ""}>${html}</a>`;
    }
  }
  return html;
}

function block(base: string, node: DocNode): string {
  const inside = () => (node.content ?? []).map(inline).join("");
  const blocks = () => (node.content ?? []).map((child) => block(base, child)).join("");
  switch (node.type) {
    case "paragraph": {
      const html = inside();
      return html ? `<p>${html}</p>` : "";
    }
    case "heading": {
      const html = inside();
      // A page has one h1, its title. Headings inside the body start a level below it.
      return html ? `<h${node.attrs?.level === 3 ? 3 : 2}>${html}</h${node.attrs?.level === 3 ? 3 : 2}>` : "";
    }
    case "bulletList":
      return `<ul>${blocks()}</ul>`;
    case "orderedList":
      return `<ol>${blocks()}</ol>`;
    case "listItem":
      return `<li>${blocks()}</li>`;
    case "blockquote":
      return `<blockquote>${blocks()}</blockquote>`;
    case "horizontalRule":
      return "<hr>";
    case "picture": {
      if (!isPicture(node.attrs)) return "";
      const size =
        node.attrs.size === "wide" || node.attrs.size === "full" ? (node.attrs.size as "wide" | "full") : null;
      return picture(base, node.attrs, size ? { size, sizes: SIZES[size] } : {});
    }
    case "split": {
      const text = blocks();
      const photo = isPicture(node.attrs?.picture) ? picture(base, node.attrs.picture, { sizes: SIZES.split }) : "";
      // Half a section is not a section: the words alone, or the photo alone, are written as they would be anywhere.
      if (!photo) return text;
      if (!text) return photo;
      return `<div class="split${node.attrs?.flip === true ? " flip" : ""}">${photo}<div>${text}</div></div>`;
    }
    case "photos": {
      const list = picturesOf(node.attrs?.pictures);
      if (!list.length) return "";
      if (node.attrs?.compare === true) {
        if (list.length < 2) return picture(base, list[0]!);
        const sizes = SIZES.row(2);
        return `<div class="photos two compare">${picture(base, list[0]!, { sizes, label: "Before" })}${picture(base, list[1]!, { sizes, label: "After" })}</div>`;
      }
      if (list.length === 1) return picture(base, list[0]!);
      const sizes = SIZES.row(list.length);
      const count = ["two", "three", "four"][list.length - 2] ?? "grid";
      return `<div class="photos ${count}">${list.map((p) => picture(base, p, { sizes })).join("")}</div>`;
    }
    case "pullQuote": {
      const said = words(node.attrs?.text);
      const name = words(node.attrs?.name);
      if (!said) return "";
      const lines = said
        .split(/\n+/)
        .map((line) => `<p>${escape(line.trim())}</p>`)
        .join("");
      return `<figure class="quote"><blockquote>${lines}</blockquote>${name ? `<figcaption>${escape(name)}</figcaption>` : ""}</figure>`;
    }
    case "note": {
      const text = blocks();
      return text ? `<div class="note">${text}</div>` : "";
    }
    case "facts": {
      const list = factsOf(node.attrs?.items);
      return list.length
        ? `<dl class="facts">${list.map((one) => `<div><dt>${escape(one.label)}</dt><dd>${escape(one.value)}</dd></div>`).join("")}</dl>`
        : "";
    }
    case "action": {
      const label = words(node.attrs?.label);
      const href = safeHref(node.attrs?.href);
      if (!label || !href) return "";
      const outside = /^https?:/i.test(href);
      return `<p class="action"><a class="button" href="${escape(href)}"${outside ? ' rel="noopener noreferrer"' : ""}>${escape(label)}</a></p>`;
    }
    case "video": {
      const video = videoOf(node.attrs?.url);
      // YouTube refuses to play for a page that does not say where it is, so the player is told the site's address
      // (and nothing more) whatever the page's own rule for other links is.
      return video
        ? `<div class="video"><iframe src="${video.src}" title="${video.title}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`
        : "";
    }
    default:
      return "";
  }
}

/** The body as HTML. Anything the document holds that is not listed above is left out. */
export const toHtml = (doc: Doc, base: string) => (doc.content ?? []).map((node) => block(base, node)).join("\n");

/** The body's words, for counting and for a summary nobody wrote. */
export function toText(doc: Doc): string {
  const parts: string[] = [];
  const walk = (node: DocNode) => {
    if (node.text) parts.push(node.text);
    if (node.type === "pullQuote") parts.push(words(node.attrs?.text), " ", words(node.attrs?.name));
    if (node.type === "facts") for (const one of factsOf(node.attrs?.items)) parts.push(one.label, " ", one.value, " ");
    if (node.type === "action") parts.push(words(node.attrs?.label));
    for (const child of node.content ?? []) walk(child);
    if (node.type !== "text" && node.type !== "hardBreak") parts.push(" ");
  };
  for (const node of doc.content ?? []) walk(node);
  return parts.join("").replace(/\s+/g, " ").trim();
}

/** Every picture in the body, in order. */
export function picturesIn(doc: Doc): Picture[] {
  const found: Picture[] = [];
  const walk = (node: DocNode) => {
    if (node.type === "picture" && isPicture(node.attrs)) found.push(node.attrs);
    if (node.type === "split" && isPicture(node.attrs?.picture)) found.push(node.attrs.picture);
    if (node.type === "photos") found.push(...picturesOf(node.attrs?.pictures));
    for (const child of node.content ?? []) walk(child);
  };
  for (const node of doc.content ?? []) walk(node);
  return found;
}

/**
 * A picture nobody described still needs words for people who cannot see it. Its caption says the most; failing
 * that, what it belongs to. The person's own description always wins.
 */
export const described = (picture: Picture, fallback: string): Picture =>
  picture.alt?.trim() ? picture : { ...picture, alt: picture.caption?.trim() || fallback };

/** The body with every undescribed picture given its fallback words. */
export function describedDoc(doc: Doc, title: string): Doc {
  const fallback = `Photo from ${title}`;
  const attrs = (node: DocNode): DocAttrs | undefined => {
    if (node.type === "picture" && isPicture(node.attrs)) return { ...described(node.attrs, fallback) };
    if (node.type === "split" && isPicture(node.attrs?.picture))
      return { ...node.attrs, picture: described(node.attrs.picture, fallback) as unknown as DocValue };
    if (node.type === "photos")
      return {
        ...node.attrs,
        pictures: picturesOf(node.attrs?.pictures).map((p) => described(p, fallback)) as unknown as DocValue,
      };
    return node.attrs;
  };
  const walk = (node: DocNode): DocNode => {
    const next = attrs(node);
    return { ...node, ...(next ? { attrs: next } : {}), ...(node.content ? { content: node.content.map(walk) } : {}) };
  };
  return { ...doc, content: (doc.content ?? []).map(walk) };
}

/** An album's photos, each with words: "Hillcrest repipe, photo 3 of 12" where none were written. */
export const describedPhotos = (photos: Picture[], title: string): Picture[] =>
  photos.map((p, at) => described(p, `${title}, photo ${at + 1} of ${photos.length}`));

/** The first couple of sentences, cut at a word, for a post whose summary was left empty. */
export function summaryOf(doc: Doc, most = 160): string {
  const text = toText(doc);
  if (text.length <= most) return text;
  // Whole sentences when they fit; otherwise whole words and a mark that there is more.
  const whole = text.slice(0, most + 1).match(/^.*[.!?](?=\s)/s)?.[0];
  return whole && whole.length >= 60 ? whole : `${text.slice(0, most - 1).replace(/\s+\S*$/, "")}…`;
}

/** A title as it reads in an address: "Spring Tune-Ups & More!" is "spring-tune-ups-more". */
export const slugOf = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
