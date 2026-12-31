import { env } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";
import { decompress } from "fzstd";
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from "hyparquet";

import { prospects } from "../db/schema.ts";
import { titleCase } from "../lib/format.ts";
import { type Place, plainName, sift } from "../lib/places.ts";
import { assess } from "../lib/score.ts";
import { gazetteerUrl, STATE_NUMBER, surveyUrl, type Town, townNamed, townsFrom, townsNear } from "../lib/towns.ts";
import { db, Problem, profile, readSetting, writeSetting } from "./core.server.ts";

/** West, south, east, north. */
type Box = readonly [number, number, number, number];
const CATALOG = "https://stac.overturemaps.org";
const BUSY = "The business list is not answering. Try again in a few minutes.";

/** These services turn away requests that do not say what is asking. */
const headers = { "user-agent": "local-business-finder/1.0" };

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) }).catch((error: unknown) => {
    console.error("place list", new URL(url).host, error);
  });
  if (!response?.ok) {
    if (response) console.error("place list", new URL(url).host, response.status);
    throw new Problem(BUSY);
  }
  return (await response.json()) as T;
}

/** Some towns come back as little more than a dot. Looking wider is safe: only addresses in the town are kept. */
function roomy([west, south, east, north]: Box): Box {
  const x = Math.max(0, 0.16 - (east - west)) / 2;
  const y = Math.max(0, 0.16 - (north - south)) / 2;
  return [west - x, south - y, east + x, north + y];
}

/** Where a city is. Asked once and then kept, because cities do not move. */
async function boxOf(city: string, state: string): Promise<Box> {
  const key = `${city}, ${state}`.toUpperCase();
  const known = (await readSetting<Record<string, Box>>("cityBoxes")) ?? {};
  if (known[key]) return known[key];
  type Hit = { boundingbox?: [string, string, string, string] };
  const ask = (query: Record<string, string>) =>
    json<Hit[]>(
      `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ ...query, countrycodes: "us", format: "jsonv2", limit: "1" })}`,
    );
  // Towns without a city hall of their own are only found by a plain search.
  const hit = (await ask({ city, state }))[0] ?? (await ask({ q: `${city}, ${state}` }))[0];
  if (!hit?.boundingbox) throw new Problem(`There is no ${city} in ${state}. Check the spelling.`);
  const [south, north, west, east] = hit.boundingbox.map(Number) as [number, number, number, number];
  const box: Box = [west, south, east, north];
  await writeSetting("cityBoxes", { ...known, [key]: box });
  return box;
}

interface Links {
  readonly links: readonly { readonly rel: string; readonly href: string; readonly latest?: boolean }[];
}
const meets = (a: readonly number[], b: Box) => a[0]! <= b[2] && a[2]! >= b[0] && a[1]! <= b[3] && a[3]! >= b[1];

/** The files of the newest monthly release that cover an area. */
async function filesFor(box: Box): Promise<string[]> {
  const saved = await readSetting<{ at: number; files: { box: number[]; url: string }[] }>("placeFiles");
  let files = saved && Date.now() - saved.at < 7 * 86_400_000 ? saved.files : undefined;
  if (!files) {
    const catalog = await json<Links>(`${CATALOG}/catalog.json`);
    const release = catalog.links.find((l) => l.rel === "child" && l.latest)?.href;
    if (!release) throw new Problem(BUSY);
    const home = new URL("places/place/collection.json", release).href;
    const items = (await json<Links>(home)).links.filter((l) => l.rel === "item");
    files = [];
    for (const item of items) {
      const one = await json<{ bbox: number[]; assets: { aws?: { href: string } } }>(new URL(item.href, home).href);
      if (one.assets.aws) files.push({ box: one.bbox, url: one.assets.aws.href });
    }
    await writeSetting("placeFiles", { at: Date.now(), files });
  }
  return files.filter((f) => meets(f.box, box)).map((f) => f.url);
}

/** Plain JavaScript on purpose: Cloudflare does not let an app build WebAssembly while it runs. */
const compressors = {
  ZSTD: (input: Uint8Array, length: number) => decompress(input, new Uint8Array(length)),
};
const COLUMNS = [
  "id",
  "bbox",
  "names",
  "taxonomy",
  "confidence",
  "operating_status",
  "websites",
  "emails",
  "phones",
  "brand",
  "addresses",
];

/** Reads only the few megabytes that cover one city out of a list of every place on Earth. */
async function placesIn(box: Box): Promise<Place[]> {
  const found: Place[] = [];
  for (const url of await filesFor(box)) {
    try {
      const file = await asyncBufferFromUrl({ url, requestInit: { headers } });
      const metadata = await parquetMetadataAsync(file);
      let start = 0;
      for (const group of metadata.row_groups) {
        const end = start + Number(group.num_rows);
        const range = (path: string) => {
          const s = group.columns.find((c) => c.meta_data?.path_in_schema.join(".") === path)?.meta_data?.statistics;
          return s ? ([Number(s.min_value), Number(s.max_value)] as const) : undefined;
        };
        const [x, y] = [range("bbox.xmin"), range("bbox.ymin")];
        if (!x || !y || meets([x[0], y[0], x[1], y[1]], box)) {
          const rows = (await parquetReadObjects({
            file,
            metadata,
            compressors,
            columns: COLUMNS,
            rowStart: start,
            rowEnd: end,
          })) as unknown as (Place & { bbox: { xmin: number; ymin: number } })[];
          for (const row of rows) {
            const { xmin, ymin } = row.bbox;
            if (meets([xmin, ymin, xmin, ymin], box)) found.push(row);
          }
        }
        start = end;
      }
    } catch (error) {
      console.error("place list", error);
      // A release is taken down after about two months, so look the newest one up again next time.
      await writeSetting("placeFiles", null);
      throw new Problem(BUSY);
    }
  }
  return found;
}

/**
 * Every town of a state, with where it is and what a household there earns. Two public lists, read once a year
 * and kept. Never needed: when they cannot be read, searching goes on without them.
 */
export async function townsOf(state: string): Promise<Town[]> {
  const st = state.toUpperCase();
  const number = STATE_NUMBER[st];
  if (!number) return [];
  const key = `towns:${st}`;
  const saved = await readSetting<{ at: number; towns: Town[] }>(key);
  if (saved && Date.now() - saved.at < 365 * 86_400_000) return saved.towns;
  try {
    const list = await fetch(gazetteerUrl(number), { headers, signal: AbortSignal.timeout(30_000) });
    if (!list.ok) throw new Error(`gazetteer ${list.status}`);
    // The survey figures are the part that can be missing. The towns alone still allow a search by distance.
    const survey = await fetch(surveyUrl(number), { headers, signal: AbortSignal.timeout(30_000) })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    const towns = townsFrom(await list.text(), survey);
    if (towns.length === 0) throw new Error("no towns");
    // Without the figures, ask again tomorrow instead of in a year.
    const at = towns.some((one) => one.income) ? Date.now() : Date.now() - 364 * 86_400_000;
    await writeSetting(key, { at, towns });
    return towns;
  } catch (error) {
    console.error("town list", error);
    return saved?.towns ?? [];
  }
}

/** The towns around one, for searching a wider area. */
export async function nearby(city: string, state: string, miles: number) {
  const towns = await townsOf(state);
  if (towns.length === 0) throw new Problem("The list of towns is not answering. Try again in a few minutes.");
  const near = townsNear(towns, city, miles);
  if (near.length === 0) throw new Problem(`There is no ${city} in ${state.toUpperCase()}. Check the spelling.`);
  return near.map(({ name, miles: away, people, income }) => ({
    name,
    miles: Math.round(away),
    people: people ?? null,
    income: income ?? null,
  }));
}

/** Adds the independent businesses of one city. Ones already here are left alone. */
export async function findBusinesses(city: string, state: string, withoutWebsite: boolean) {
  if (!/^[A-Za-z]{2}$/.test(state)) throw new Problem("Use a two-letter state, such as CA.");
  const box = roomy(await boxOf(city, state));
  const [rows, towns] = await Promise.all([placesIn(box), townsOf(state)]);
  const { keep, skipped } = sift(rows, city, state, withoutWebsite);
  const income = townNamed(towns, city)?.income ?? null;
  return { ...(await addPlaces(keep, city, state, income)), skipped };
}

export async function addPlaces(
  keep: ReturnType<typeof sift>["keep"],
  city: string,
  state: string,
  areaIncome: number | null = null,
) {
  const d = db();
  const now = new Date();

  // Leads found before the list's finer labels were kept get theirs now, and are judged again with it.
  const labels = keep.map((p) => ({ placeId: p.placeId, leaf: p.leaf }));
  for (let at = 0; at < labels.length; at += 500)
    await env.DB.prepare(
      `UPDATE prospects SET leaf = j.value->>'leaf'
       FROM json_each(?1) AS j WHERE prospects.placeId = j.value->>'placeId' AND prospects.leaf IS NULL`,
    )
      .bind(JSON.stringify(labels.slice(at, at + 500)))
      .run();
  const here = await d.select().from(prospects).where(eq(prospects.city, city));
  const judged = here.map((p) => ({ id: p.id, ...assess({ ...p, areaIncome }, now) }));
  for (let at = 0; at < judged.length; at += 500)
    await env.DB.prepare(
      `UPDATE prospects SET score = j.value->>'score', fit = j.value->>'fit', trade = j.value->>'trade', areaIncome = ?2
       FROM json_each(?1) AS j WHERE prospects.id = j.value->>'id'`,
    )
      .bind(JSON.stringify(judged.slice(at, at + 500)), areaIncome)
      .run();

  // Charities from the IRS list come without a website. When this list knows it, fill it in instead of adding a twin.
  const bare = await d
    .select({ id: prospects.id, name: prospects.name, email: prospects.email, phone: prospects.phone })
    .from(prospects)
    .where(and(eq(prospects.city, city), isNull(prospects.website), eq(prospects.kind, "charity")));
  const charities = new Map(bare.map((p) => [plainName(p.name), p]));
  const taken = await d.select({ host: prospects.host, placeId: prospects.placeId }).from(prospects);
  const known = new Set(taken.flatMap((p) => [p.host, p.placeId].filter((one) => one !== null)));
  const rows: Record<string, unknown>[] = [];
  let matched = 0;
  for (const p of keep) {
    // One website is one lead, also when a charity in this city shares it with a lead from another.
    if (known.has(p.placeId) || (p.host && known.has(p.host))) continue;
    known.add(p.placeId);
    if (p.host) known.add(p.host);
    const twin = p.website ? charities.get(plainName(p.name)) : undefined;
    if (twin) {
      charities.delete(plainName(p.name));
      matched++;
      await d
        .update(prospects)
        .set({
          website: p.website,
          host: p.host,
          websiteStatus: "found",
          placeId: p.placeId,
          confidence: p.confidence,
          email: twin.email ?? p.email,
          phone: twin.phone ?? p.phone,
        })
        .where(eq(prospects.id, twin.id));
      continue;
    }
    const lead = {
      ...p,
      areaIncome,
      websiteStatus: p.website ? "found" : "none",
      ntee: null,
      revenue: null,
      filedThrough: null,
      contactName: null,
      introducedBy: null,
      audit: null,
    };
    rows.push({ ...lead, solo: p.solo ? 1 : 0, id: crypto.randomUUID(), ...assess(lead, now) });
  }
  let added = 0;
  for (let at = 0; at < rows.length; at += 300) {
    const result = await env.DB.prepare(
      `INSERT INTO prospects (id, workspaceId, name, kind, address, city, state, category, leaf, trade, areaIncome, placeId, website, host, websiteStatus, email, phone, confidence, places, solo, fit, score, status, touches, createdAt)
       SELECT j.value->>'id', 'main', j.value->>'name', j.value->>'kind', j.value->>'address', j.value->>'city', ?3, j.value->>'category', j.value->>'leaf',
              j.value->>'trade', j.value->>'areaIncome', j.value->>'placeId',
              j.value->>'website', j.value->>'host', j.value->>'websiteStatus', j.value->>'email', j.value->>'phone', j.value->>'confidence', j.value->>'places',
              j.value->>'solo', j.value->>'fit', j.value->>'score', 'new', 0, ?2
       FROM json_each(?1) AS j WHERE true
       ON CONFLICT DO NOTHING`,
    )
      .bind(JSON.stringify(rows.slice(at, at + 300)), Date.now(), state.toUpperCase())
      .run();
    added += result.meta.changes;
  }
  return { added, matched };
}

/** Remembers where you look for clients, for the filters and the next search. */
export async function remember(state: string, cities: readonly string[]): Promise<void> {
  const me = await profile();
  const st = state.toUpperCase();
  const kept = me.state === st ? me.cities : [];
  const has = new Set(kept.map((c) => c.toUpperCase()));
  await writeSetting("profile", {
    ...me,
    state: st,
    cities: [...kept, ...cities.filter((c) => !has.has(c.toUpperCase()))],
  });
}

/** Finds one city's businesses, adds the new ones as leads, and remembers the city for the filters. */
export async function findIn(cityTyped: string, state: string, withoutWebsite: boolean) {
  const city = titleCase(cityTyped);
  const out = await findBusinesses(city, state, withoutWebsite);
  await remember(state, [city]);
  return out;
}
