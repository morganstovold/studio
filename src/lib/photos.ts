/**
 * How many large photos a website has. A site is built around its photos, so a lead with a dozen good ones can be
 * shown a design at once, and one with only thumbnails needs a photographer first.
 *
 * Most of it is read from the page's own code, where an image's size is very often written down (in the tag, in
 * the list of sizes a browser may choose from, or in the address itself). The few that say nothing can be asked
 * for their first bytes, which hold the size.
 */

/** A photo this wide or wider can lead a page. */
export const LARGE = 800;
/** Six is enough to design a home page with. */
export const ENOUGH = 6;

export interface Pictures {
  /** Photos known to be large. */
  readonly large: number;
  /** Every picture that might be a photo. */
  readonly seen: number;
}

export interface Candidate {
  readonly url: string;
  /** The widest this picture is known to come, when the code says. */
  readonly width?: number;
}

const NOT_A_PHOTO =
  /logo|icon|sprite|favicon|badge|avatar|spacer|pixel|placeholder|loading|spinner|arrow|button|banner-ad|captcha|emoji|flag|seal|award|rating|stars?\b|payment|visa|mastercard|facebook|instagram|twitter|linkedin|youtube|yelp|google|bbb\b|map\b|\.svg(\?|$)|\.gif(\?|$)|\.ico(\?|$)|data:image/i;

/** A size written into an image's address by the service that serves it. */
function widthInAddress(url: string): number | undefined {
  const sizes = [
    /[-_](\d{3,4})x(\d{3,4})(?=\.[a-z]{3,4}(?:$|\?))/i, // WordPress: photo-1024x768.jpg
    /\/w_(\d{3,4})[,/]/i, // Wix and Cloudinary
    /[?&](?:w|width|wid|maxwidth|imwidth)=(\d{3,4})\b/i,
    /[?&]format=(\d{3,4})w\b/i, // Squarespace
    /\/(\d{3,4})x(\d{3,4})\//,
    /=w(\d{3,4})(?:-h\d+)?(?:$|[-&])/i, // Google
    /\/rs=w:(\d{3,4})/i, // GoDaddy
  ]
    .map((pattern) => Number(pattern.exec(url)?.[1]))
    .filter((n) => Number.isFinite(n) && n >= 50 && n <= 8000);
  return sizes.length ? Math.max(...sizes) : undefined;
}

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(1)
    .find((v) => v !== undefined);

/** Every picture on a page that could be a photo, each once, with the widest size the code admits to. */
export function photoCandidates(html: string, base: string): Candidate[] {
  const found = new Map<string, Candidate>();
  const add = (raw: string | undefined, width?: number) => {
    const address = raw?.trim().replace(/&amp;/g, "&");
    if (!address || NOT_A_PHOTO.test(address)) return;
    let url: URL;
    try {
      url = new URL(address, base);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol)) return;
    // One photo offered at several sizes is one photo: its name without the size is what tells them apart.
    const key = `${url.hostname}${url.pathname}`
      .toLowerCase()
      .replace(/[-_]\d{2,4}x\d{2,4}(?=\.[a-z]{3,4}$)/, "")
      .replace(/\/(w_\d+[^/]*|v1\/(fill|fit)\/[^/]+|rs=[^/]+|\d{2,4}x\d{2,4})\//g, "/")
      .replace(/-scaled(?=\.[a-z]{3,4}$)/, "");
    const known = Math.max(width ?? 0, widthInAddress(url.href) ?? 0) || undefined;
    const before = found.get(key);
    if (!before || (known ?? 0) > (before.width ?? 0))
      found.set(key, { url: url.href, ...((known ?? before?.width) ? { width: known ?? before?.width } : {}) });
  };
  const fromSet = (set: string | undefined) => {
    for (const part of set?.split(/,\s+(?=\S)/) ?? []) {
      const [address, size] = part.trim().split(/\s+/);
      add(address, size?.endsWith("w") ? Number.parseInt(size, 10) || undefined : undefined);
    }
  };
  for (const [tag] of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const shown = Number.parseInt(attribute(tag, "width") ?? "", 10);
    // An image the page itself draws small is a thumbnail whatever its file holds.
    const small = Number.isFinite(shown) && shown > 0 && shown < 200 && !/srcset/i.test(tag);
    if (small) continue;
    const width = Number.isFinite(shown) && shown >= 200 ? shown : undefined;
    for (const name of ["src", "data-src", "data-lazy-src", "data-original", "data-image", "data-bg"])
      add(attribute(tag, name), width);
    fromSet(attribute(tag, "srcset"));
    fromSet(attribute(tag, "data-srcset"));
  }
  for (const [, address] of html.matchAll(/background(?:-image)?\s*:[^;"'}]*url\(\s*["']?([^"')]+)["']?\s*\)/gi))
    add(address);
  // Links straight to a picture file are what a gallery opens at full size.
  for (const [, address] of html.matchAll(/<a\b[^>]*\shref=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/gi))
    add(address);
  return [...found.values()];
}

export function picturesOf(candidates: readonly Candidate[]): Pictures {
  return { large: candidates.filter((one) => (one.width ?? 0) >= LARGE).length, seen: candidates.length };
}

/** The width of a JPEG, PNG, WebP or GIF, from the first bytes of the file. */
export function widthOf(bytes: Uint8Array): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47) return view.getUint32(16);
  if (bytes.length >= 30 && text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
    const kind = text(12, 4);
    if (kind === "VP8X") return (view.getUint32(24, true) & 0xffffff) + 1;
    if (kind === "VP8 ") return view.getUint16(26, true) & 0x3fff;
    if (kind === "VP8L") return (view.getUint32(21, true) & 0x3fff) + 1;
  }
  if (bytes.length >= 10 && text(0, 3) === "GIF") return view.getUint16(6, true);
  if (bytes.length >= 4 && view.getUint16(0) === 0xffd8) {
    // A JPEG is a run of labelled blocks. The one that starts the picture itself carries its size.
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return undefined;
      const mark = bytes[at + 1]!;
      if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc)
        return view.getUint16(at + 7);
      at += 2 + view.getUint16(at + 2);
    }
  }
  return undefined;
}
