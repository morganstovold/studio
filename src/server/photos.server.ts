import { credential } from "./connections.server.ts";
import { decrypt, encrypt, readSetting, writeSetting } from "./core.server.ts";

/** A stock photo that may be used on a client's site for free. */
export interface Found {
  readonly url: string;
  /** A small copy, enough for Claude to judge it by. */
  readonly small: string;
  readonly alt: string;
  readonly by: string;
  readonly source: "Pexels" | "Pixabay" | "Openverse";
}
export interface Want {
  readonly search: string;
  /** Another way to say the same thing, tried as well. */
  readonly also?: string | undefined;
  readonly section: string;
  readonly shape: "landscape" | "portrait" | "square";
}

async function read<T>(url: string, headers: Record<string, string>): Promise<T | undefined> {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
    if (response.ok) return (await response.json()) as T;
    console.error("photo search", new URL(url).hostname, response.status);
    await response.body?.cancel();
  } catch (error) {
    console.error("photo search", error instanceof Error ? error.name : "failed");
  }
  return undefined;
}

interface PexelsPhoto {
  readonly photographer: string;
  readonly alt: string | null;
  readonly src: { readonly large2x: string; readonly medium: string };
}
async function pexels(key: string, want: Want, most: number): Promise<Found[]> {
  const query = new URLSearchParams({ query: want.search, orientation: want.shape, per_page: String(most) });
  const out = await read<{ photos?: PexelsPhoto[] }>(`https://api.pexels.com/v1/search?${query}`, {
    authorization: key,
  });
  return (out?.photos ?? []).map((p) => ({
    url: p.src.large2x,
    small: p.src.medium,
    alt: p.alt || want.search,
    by: p.photographer,
    source: "Pexels" as const,
  }));
}

interface PixabayPhoto {
  readonly largeImageURL: string;
  readonly webformatURL: string;
  readonly tags: string;
  readonly user: string;
}
const PIXABAY = "https://pixabay.com/api/";
/** Pixabay hands out pictures up to 1280 pixels wide, and asks that every one used is copied, which we do. */
async function pixabay(key: string, want: Want, most: number): Promise<Found[]> {
  // Pixabay only returns photos tagged with every word, so a long search finds little. Shorter ones follow.
  const words = want.search.split(/\s+/).filter(Boolean);
  const out: Found[] = [];
  for (const search of new Set([want.search, words.slice(0, 3).join(" "), words.slice(0, 2).join(" ")])) {
    if (out.length >= most) break;
    out.push(...(await pixabayOnce(key, { ...want, search }, most)));
  }
  return [...new Map(out.map((one) => [one.url, one])).values()];
}
async function pixabayOnce(key: string, want: Want, most: number): Promise<Found[]> {
  const query = new URLSearchParams({
    key,
    q: want.search.slice(0, 100),
    image_type: "photo",
    orientation: want.shape === "landscape" ? "horizontal" : want.shape === "portrait" ? "vertical" : "all",
    min_width: want.shape === "portrait" ? "700" : "1100",
    safesearch: "true",
    per_page: String(Math.max(3, most)),
  });
  const out = await read<{ hits?: PixabayPhoto[] }>(`${PIXABAY}?${query}`, {});
  return (out?.hits ?? [])
    .filter((p) => p.largeImageURL && p.webformatURL)
    .map((p) => ({
      url: p.largeImageURL,
      small: p.webformatURL,
      alt: p.tags || want.search,
      by: p.user,
      source: "Pixabay" as const,
    }));
}

const OPENVERSE = "https://api.openverse.org/v1";
interface Pass {
  readonly sealed: string;
  readonly until: number;
  /** The key it was given for, so a new key never rides on an old pass. */
  readonly id: string;
}
/** Openverse swaps the key for a pass that lasts some hours. It is kept until shortly before it ends. */
async function openversePass(key: string): Promise<string | undefined> {
  const [id, secret] = key.split(":");
  if (!id || !secret) return undefined;
  const kept = await readSetting<Pass | null>("openversePass");
  if (kept && kept.id === id && kept.until > Date.now() + 60_000) {
    try {
      return await decrypt(kept.sealed);
    } catch {
      // Falls through to a new one.
    }
  }
  try {
    const response = await fetch(`${OPENVERSE}/auth_tokens/token/`, {
      method: "POST",
      body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(12_000),
    });
    const out = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
    if (!response.ok || !out?.access_token) {
      console.error("photo search", "openverse pass", response.status);
      return undefined;
    }
    await writeSetting("openversePass", {
      sealed: await encrypt(out.access_token),
      until: Date.now() + (out.expires_in ?? 3600) * 1000,
      id,
    } satisfies Pass);
    return out.access_token;
  } catch (error) {
    console.error("photo search", error instanceof Error ? error.name : "failed");
    return undefined;
  }
}

/** Whether Openverse has the key and the emailed link was clicked. Undefined when there is no key or no answer. */
export async function openverseState(): Promise<{ verified: boolean } | undefined> {
  const key = await credential("openverse");
  const pass = key && (await openversePass(key));
  if (!pass) return undefined;
  const out = await read<{ verified?: boolean }>(`${OPENVERSE}/rate_limit/`, { authorization: `Bearer ${pass}` });
  return out ? { verified: out.verified === true } : undefined;
}

interface OpenversePhoto {
  readonly url: string;
  readonly thumbnail: string;
  readonly title: string | null;
  readonly creator: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly filesize: number | null;
  readonly filetype: string | null;
}
/**
 * Openverse gathers photos from many free libraries. Only those given to the public domain are asked for, which may
 * be used on a client's site and changed, with no credit owed.
 */
async function openverse(key: string, want: Want, most: number): Promise<Found[]> {
  const pass = await openversePass(key);
  if (!pass) return [];
  const query = new URLSearchParams({
    q: want.search.slice(0, 200),
    license: "cc0,pdm",
    category: "photograph",
    aspect_ratio: want.shape === "landscape" ? "wide" : want.shape === "portrait" ? "tall" : "square",
    page_size: "20",
  });
  const out = await read<{ results?: OpenversePhoto[] }>(`${OPENVERSE}/images/?${query}`, {
    authorization: `Bearer ${pass}`,
  });
  return (out?.results ?? [])
    .filter(
      (p) =>
        p.url &&
        p.thumbnail &&
        (p.width ?? 0) >= (want.shape === "portrait" ? 700 : 1100) &&
        // Larger files are not copied, and scans and drawings come as other types.
        (p.filesize ?? 0) < 5_000_000 &&
        /^(jpe?g|png|webp)$/i.test(p.filetype ?? /\.(\w+)(?:\?|$)/.exec(p.url)?.[1] ?? ""),
    )
    .slice(0, most)
    .map((p) => ({
      url: p.url,
      small: p.thumbnail,
      alt: p.title || want.search,
      by: p.creator || "Openverse",
      source: "Openverse" as const,
    }));
}

/** The libraries that are connected, the one with the largest photos first. */
async function libraries() {
  const [pexelsKey, pixabayKey, openverseKey] = await Promise.all([
    credential("pexels"),
    credential("pixabay"),
    credential("openverse"),
  ]);
  return [
    ...(pexelsKey
      ? [{ name: "Pexels" as const, find: (want: Want, most: number) => pexels(pexelsKey, want, most) }]
      : []),
    ...(pixabayKey
      ? [{ name: "Pixabay" as const, find: (want: Want, most: number) => pixabay(pixabayKey, want, most) }]
      : []),
    ...(openverseKey
      ? [{ name: "Openverse" as const, find: (want: Want, most: number) => openverse(openverseKey, want, most) }]
      : []),
  ];
}

/** [a1, a2], [b1] becomes a1, b1, a2. */
export const inTurn = <T>(lists: readonly (readonly T[])[]): T[] =>
  Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) =>
    lists.flatMap((l) => (i < l.length ? [l[i]!] : [])),
  ).flat();

/** Three choices for each photo the brief asks for. A search that fails is skipped: the page can do without. */
export async function findPhotos(
  wants: readonly Want[],
  /** Photos turned down before. They are only offered again when nothing new is found. */
  avoid: ReadonlySet<string> = new Set(),
): Promise<(Found & Want)[]> {
  const from = await libraries();
  if (!from.length) return [];
  const asked = wants.slice(0, 6);
  // Searches overlap, so ask for more than needed and never offer the same photo twice.
  const results = await Promise.all(
    asked.map(async (want) => {
      const lists = await Promise.all(
        from.map(async (library) => {
          const found = await library.find(want, 8);
          const more = want.also ? await library.find({ ...want, search: want.also }, 8) : [];
          // One from each wording in turn, so both get a say.
          return found.flatMap((one, i) => (more[i] ? [one, more[i]] : [one])).concat(more.slice(found.length));
        }),
      );
      // And one from each library in turn, so a second library widens the choice instead of waiting for the first to fail.
      return inTurn(lists);
    }),
  );
  const seen = new Set<string>();
  return asked.flatMap((want, i) =>
    results[i]!.filter((p) => !seen.has(p.url))
      .toSorted((a, b) => Number(avoid.has(a.url)) - Number(avoid.has(b.url)))
      .slice(0, 3)
      .map((p) => {
        seen.add(p.url);
        return { ...p, ...want };
      }),
  );
}

/** Whether Pexels accepts a key. Undefined when it cannot be reached. */
export async function pexelsAccepts(key: string): Promise<boolean | undefined> {
  try {
    const response = await fetch("https://api.pexels.com/v1/search?query=house&per_page=1", {
      headers: { authorization: key },
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel();
    return response.ok ? true : response.status === 401 || response.status === 403 ? false : undefined;
  } catch {
    return undefined;
  }
}

/** Whether Pixabay accepts a key. Undefined when it cannot be reached. */
export async function pixabayAccepts(key: string): Promise<boolean | undefined> {
  try {
    const response = await fetch(`${PIXABAY}?${new URLSearchParams({ key, q: "house", per_page: "3" })}`, {
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel();
    return response.ok
      ? true
      : response.status === 400 || response.status === 401 || response.status === 403
        ? false
        : undefined;
  } catch {
    return undefined;
  }
}

/** The widest photo the connected libraries give, or nothing when none is connected. */
export async function photosReady(): Promise<{ widest: number } | undefined> {
  const from = await libraries();
  return from.length ? { widest: from[0]!.name === "Pexels" ? 1880 : 1280 } : undefined;
}
