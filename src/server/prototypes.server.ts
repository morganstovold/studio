import { env } from "cloudflare:workers";
import { and, desc, eq, type SQL, sql } from "drizzle-orm";

import { companies, deals, prototypes, prototypeVersions } from "../db/schema.ts";
import { type Activity, follow, isBuilding, nothing, type Note, type Progress, STEPS } from "../lib/activity.ts";
import { pageText, readingText } from "../lib/audit.ts";
import { type Brief, finishing, weaknesses } from "../lib/design.ts";
import { freeFaults, isFree } from "../lib/designer.ts";
import { DAY } from "../lib/format.ts";
import {
  applyChange,
  applyEdits,
  colorsIn,
  pagesWorthReading,
  type PictureInfo,
  type Step,
  picturesIn,
  pictureSize,
  isJudging,
  type Judging,
  PASS,
  scoreOf,
  type Study,
  tidy,
} from "../lib/prototype.ts";
import { reworkPage, type Facts, JUDGES, judgePage, type Picture, studioPage, type Spent } from "./claude.server.ts";
import { db, found, log, Problem, secretToken } from "./core.server.ts";
import { LARGEST, look, type Shot, siteToday, smaller } from "./look.server.ts";
import { findPhotos, photosReady, type Want } from "./photos.server.ts";
import { fetchPublic, frontPage, publicUrl, visit } from "./prospects.server.ts";

type Prototype = typeof prototypes.$inferSelect;
export const pictureKey = (prototypeId: string, n: number) => `prototypes/${prototypeId}/${n}`;
/** Work that has been going for longer than this was cut off, for example by closing the window. */
export const LIFE = 30 * DAY;

export async function getPrototype(id: string): Promise<Prototype> {
  const [row] = await db().select().from(prototypes).where(eq(prototypes.id, id));
  return found(row, "That prototype");
}

/** The number of a prototype's newest version, for use inside a query on prototypes. */
const NEWEST = sql`(select max(v.number) from prototype_versions v where v.prototypeId = ${prototypes.id})`;

/** Prototypes with their newest version, without the pages themselves. */
export function list(where?: SQL) {
  const p = prototypes;
  const version = <T>(column: SQL) =>
    sql<T>`(select ${column} from prototype_versions v where v.prototypeId = ${p.id} order by v.number desc limit 1)`;
  return db()
    .select({
      id: p.id,
      companyId: p.companyId,
      companyName: companies.name,
      website: companies.website,
      token: p.token,
      sharedVersion: p.sharedVersion,
      buildingAt: p.buildingAt,
      problem: p.problem,
      /** Waiting for you to choose their photos. */
      held: sql<number>`json_extract(${p.study}, '$.held') is not null`,
      expiresAt: p.expiresAt,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      newest: version<number | null>(sql`v.number`),
      summary: version<string | null>(sql`v.summary`),
      /** The newest version was saved without its final check. */
      unfinished: sql<number>`coalesce(json_extract(${p.study}, '$.unfinished.version') = ${NEWEST}, 0)`,
      /** When the judges began, while they are still looking. */
      judgingSince: sql<number | null>`json_extract(${p.study}, '$.judging.since')`,
      /** What the judges made of the newest version: 1 passed, 0 did not, nothing when it was never judged. */
      passed: sql<number | null>`json_extract(${p.study}, '$.judged."' || ${NEWEST} || '".passed')`,
      scores: sql<
        string | null
      >`(select group_concat(json_extract(o.value, '$.score'), ' · ') from json_each(json_extract(${p.study}, '$.judged."' || ${NEWEST} || '".opinions')) o)`,
      cents: sql<number>`(select coalesce(sum(v.costCents), 0) from prototype_versions v where v.prototypeId = ${p.id})`,
    })
    .from(p)
    .innerJoin(companies, eq(p.companyId, companies.id))
    .where(where)
    .orderBy(desc(p.updatedAt));
}

export async function start(companyId: string): Promise<string> {
  const id = crypto.randomUUID();
  await db()
    .insert(prototypes)
    .values({ id, companyId, token: secretToken(), expiresAt: Date.now() + LIFE });
  return id;
}

/** Reads their front page and the few inner pages that say the most. */
const GALLERY = /gallery|photo|picture|project|portfolio|before|work|album/i;

/** Sites read before this moment had their tables flattened, so a class time lost its day. */
const TABLES_KEPT = Date.UTC(2026, 11, 18, 9);

const open = (urls: readonly string[]) =>
  Promise.all(urls.map((url) => (async () => visit(publicUrl(url)))().catch(() => undefined)));
const named = (p: { url: string; html: string }) =>
  pageText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(p.html)?.[1] ?? "").slice(0, 80) || new URL(p.url).pathname;

async function studySite(website: string | null, note: (note: Note) => void) {
  const study: Study = { at: Date.now(), url: null, pages: [], colors: [] };
  if (!website) return { study, pictures: [] };
  const home = await frontPage(website).catch(() => undefined);
  if (!home || home.status !== 200) return { study, pictures: [] };
  const reading = pagesWorthReading(home.html, home.url);
  // Their best photos are often on gallery pages the words do not need. Those are opened for the pictures alone.
  const showing = pagesWorthReading(home.html, home.url, 40)
    .filter((url) => !reading.includes(url))
    .toSorted((a, b) => Number(GALLERY.test(b)) - Number(GALLERY.test(a)))
    .slice(0, 7);
  const [inner, galleries] = await Promise.all([open(reading), open(showing)]);
  const pages = [home, ...inner.filter((p) => p?.status === 200).map((p) => p!)];
  for (const p of pages) note({ text: `Read "${named(p)}"` });
  const sheets = await Promise.all(
    [...home.html.matchAll(/<link\b[^>]+rel=["']?stylesheet[^>]*>/gi)]
      .flatMap(([tag]) => /href=["']([^"']+)/i.exec(tag)?.[1] ?? [])
      .slice(0, 3)
      .map((href) => (async () => (await visit(publicUrl(new URL(href, home.url).href))).html)().catch(() => "")),
  );
  const colors = colorsIn(`${home.html} ${sheets.join(" ").slice(0, 400_000)}`);
  if (colors.length) note({ text: "Their colors today", colors });
  return {
    study: {
      at: Date.now(),
      url: home.url,
      pages: pages.map((p, i) => ({
        url: p.url,
        title: pageText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(p.html)?.[1] ?? "").slice(0, 200),
        text: readingText(p.html).slice(0, i === 0 ? 10_000 : 6000),
      })),
      colors,
    } satisfies Study,
    pictures: [...pages, ...galleries.filter((p) => p?.status === 200).map((p) => p!)].flatMap((p) =>
      picturesIn(p.html, p.url),
    ),
  };
}

/** Wide strips are common on older sites, and one clear part of them is often still usable. */
const bigEnough = ({ width, height }: { width: number; height: number }) =>
  (width >= 320 && height >= 200) || (width >= 800 && height >= 150);

/** Finds and stores the stock photos a design asks for. Numbers carry on from the pictures already there. */
async function addStock(id: string, have: readonly PictureInfo[], wants: readonly Want[], onPage = "") {
  const known = new Map(have.map((p) => [p.from, p]));
  // A stock photo found before that is not on the page was turned down.
  const turnedDown = new Set(
    have
      .filter((p) => p.kind === "stock" && p.from && !new RegExp(`\\bimage-${p.n}\\b`).test(onPage))
      .map((p) => p.from!),
  );
  const offers = await findPhotos(wants, turnedDown);
  const added: PictureInfo[] = [];
  const views: Picture[] = [];
  let n = Math.max(0, ...have.map((p) => p.n));
  for (let at = 0; at < offers.length; at += 4) {
    const batch = await Promise.all(
      offers.slice(at, at + 4).map(async (offer) => {
        try {
          // One found for an earlier version is offered again, and only the small copy is needed for that.
          const before = known.get(offer.url);
          const [full, small] = await Promise.all([
            before ? undefined : fetchPublic(publicUrl(offer.url), "image/*", 5_000_000),
            fetchPublic(publicUrl(offer.small), "image/*", 1_500_000),
          ]);
          const size = before
            ? { type: before.type, width: before.width, height: before.height }
            : full?.status === 200 && full.bytes.length < 5_000_000
              ? pictureSize(full.bytes)
              : undefined;
          const view = small.status === 200 ? pictureSize(small.bytes) : undefined;
          // Claude has to see a photo to choose it, so one without a small copy is left out.
          return size && view && bigEnough(size) ? { offer, before, full, small, size, view } : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    for (const p of batch) {
      if (!p) continue;
      if (!p.before) n++;
      const about = {
        n: p.before?.n ?? n,
        kind: "stock" as const,
        alt: p.offer.alt.slice(0, 160),
        section: p.offer.section,
        ...p.size,
      };
      if (p.full) {
        await env.FILES.put(pictureKey(id, n), p.full.bytes, { httpMetadata: { contentType: p.size.type } });
        added.push({ ...about, from: p.offer.url, by: p.offer.by, source: p.offer.source });
      }
      views.push({ ...about, base64: Buffer.from(p.small.bytes).toString("base64"), mediaType: p.view.type });
    }
  }
  return { added, views };
}

/** What a small change may use, described in words. Showing them all again would cost more than it helps. */
const inWords = (pictures: readonly PictureInfo[]): Picture[] =>
  pictures.map(({ from: _from, by: _by, source: _source, ...p }) => ({ ...p, base64: "" }));

/** Copies their pictures to our storage, so the prototype works even when their site does not. */
/** More are kept than a page uses, so that turning some down still leaves a choice. */
const KEPT = 20;
async function copyPictures(
  id: string,
  wanted: readonly { url: string; alt: string; logo: boolean }[],
  have: readonly PictureInfo[],
) {
  const known = new Set(have.map((p) => p.from));
  const first = Math.max(0, ...have.map((p) => p.n));
  const all = [...new Map(wanted.map((w) => [w.url, w])).values()].filter((w) => !known.has(w.url)).slice(0, 200);
  // The start of a file is enough to know how big the picture is. The biggest and cleanest are then copied whole.
  const sizes = new Map<string, number>();
  for (let at = 0; at < all.length; at += 10)
    await Promise.all(
      all.slice(at, at + 10).map(async (w) => {
        try {
          const { bytes, status } = await fetchPublic(publicUrl(w.url), "image/*", 150_000);
          const size = status === 200 ? pictureSize(bytes) : undefined;
          if (size && !bigEnough(size)) return void sizes.set(w.url, -1);
          sizes.set(w.url, size ? worth({ ...size, from: w.url }) : 0);
        } catch {
          sizes.set(w.url, -1);
        }
      }),
    );
  const rank = (w: { url: string; logo: boolean }) => (w.logo ? Infinity : (sizes.get(w.url) ?? 0));
  const unique = all
    .filter((w) => w.logo || (sizes.get(w.url) ?? 0) >= 0)
    .toSorted((a, b) => rank(b) - rank(a))
    .slice(0, 45);
  const saved: PictureInfo[] = [];
  // Sites often keep the same file at more than one address.
  const files = new Set<string>();
  let logos = 0;
  for (let at = 0; at < unique.length && saved.length < KEPT; at += 5) {
    const batch = await Promise.all(
      unique.slice(at, at + 5).map(async (w) => {
        try {
          const { bytes, status } = await fetchPublic(publicUrl(w.url), "image/*", 4_000_000);
          if (status !== 200 || bytes.length >= 4_000_000) return undefined;
          const drawn = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE[^>]*>\s*)?<svg\b/i.test(
            new TextDecoder().decode(bytes.subarray(0, 1000)),
          );
          const size = pictureSize(bytes) ?? (drawn ? { type: "image/svg+xml", width: 0, height: 0 } : undefined);
          return size && { ...w, bytes, ...size };
        } catch {
          return undefined;
        }
      }),
    );
    for (const p of batch) {
      if (!p || saved.length >= KEPT || p.width > 8000 || p.height > 8000) continue;
      const vector = p.type === "image/svg+xml";
      const logo = p.logo && logos < 2;
      // Buttons, dividers and thumbnails would only look worse on a new page.
      if (vector ? !logo : logo ? p.width < 60 : !bigEnough(p)) continue;
      const file = `${p.type} ${p.width} ${p.height} ${p.bytes.length}`;
      if (files.has(file)) continue;
      files.add(file);
      if (logo) logos++;
      const n = first + saved.length + 1;
      await env.FILES.put(pictureKey(id, n), p.bytes, { httpMetadata: { contentType: p.type } });
      saved.push({
        n,
        kind: logo ? "logo" : "photo",
        type: p.type,
        alt: p.alt,
        width: p.width,
        height: p.height,
        from: p.url,
      });
    }
  }
  return saved;
}

/** The pictures as Claude can look at them. A few large ones are enough, and keep the cost down. */
async function forClaude(id: string, pictures: readonly PictureInfo[]): Promise<Picture[]> {
  let room = 12_000_000;
  const out: Picture[] = [];
  const large: { n: number; type: string; bytes: Uint8Array; width: number; height: number }[] = [];
  for (const { from: _from, by: _by, source: _source, ...p } of pictures) {
    let base64 = "";
    if (p.type !== "image/svg+xml") {
      const file = await env.FILES.get(pictureKey(id, p.n));
      const bytes = file && new Uint8Array(await file.arrayBuffer());
      // Claude refuses a picture with a very long side, so those are shown as smaller copies.
      if (bytes && Math.max(p.width ?? 0, p.height ?? 0) > LARGEST)
        large.push({ n: p.n, type: p.type, bytes, width: p.width!, height: p.height! });
      else if (bytes && bytes.length < 3_500_000 && bytes.length < room) {
        room -= bytes.length;
        base64 = Buffer.from(bytes).toString("base64");
      }
    }
    out.push({ ...p, base64 });
  }
  const copies = await smaller(large);
  return out.map((p) => (copies.has(p.n) ? { ...p, base64: copies.get(p.n)!, mediaType: "image/jpeg" } : p));
}

/** A family or weight that Google Fonts does not have turns the whole page into plain system type, without a sound. */
async function typeFaults(html: string): Promise<string[]> {
  const link = /<link\b[^>]*href=["'](https:\/\/fonts\.googleapis\.com\/css2?\?[^"']+)/i.exec(html)?.[1];
  if (!link) return [];
  try {
    const response = await fetch(link.replaceAll("&amp;", "&"), { signal: AbortSignal.timeout(8000) });
    await response.body?.cancel();
    return response.status === 400
      ? [
          "Google Fonts refuses the link to the fonts, so the page is shown in plain system type. A family or a weight in the link does not exist. Use only families and weights Google Fonts has, and keep the link and the names in :root the same.",
        ]
      : [];
  } catch {
    return [];
  }
}

const storyKey = (id: string) => `prototypes/${id}/story.json`;

/** Keeps what has happened so far, which is how every window follows a build. */
function storyOf(id: string) {
  let now: Activity = nothing(Date.now());
  let saved = 0;
  let saving = Promise.resolve();
  let later: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    later = undefined;
    saved = Date.now();
    const text = JSON.stringify(now);
    saving = saving.then(async () => void (await env.FILES.put(storyKey(id), text))).catch(() => undefined);
  };
  return {
    add(progress: Progress) {
      now = follow(now, progress, Date.now());
      // Text arrives in hundreds of pieces. Saving every two seconds is enough to follow along.
      if (Date.now() - saved >= 2000) save();
      // The last thing said before a quiet spell is saved too, a moment later.
      else later ??= setTimeout(save, 2000 - (Date.now() - saved));
    },
    async end() {
      clearTimeout(later);
      await saving;
      await env.FILES.delete(storyKey(id)).catch(() => undefined);
    },
  };
}
export async function storySoFar(id: string): Promise<Activity | null> {
  const prototype = await getPrototype(id);
  if (!isBuilding(prototype.buildingAt)) return null;
  const stored = await env.FILES.get(storyKey(id));
  const story = stored && (await stored.json<Activity>());
  // One left behind by a build that was cut off says nothing about this one.
  return story && story.since >= prototype.buildingAt! - 5000 ? story : nothing(prototype.buildingAt!);
}

/** Their own photos that are large enough to carry a page. */
/** Their own stamp across a photo is the first thing a visitor would see. */
const stamped = (url: string | undefined) => /w(ater)?[ _-]?mark|[_-]wm(?![a-z])/i.test(url ?? "");
const worth = (p: { width: number; height: number; from?: string }) =>
  Math.min(p.width * p.height, 2_500_000) * (stamped(p.from) ? 0.4 : 1);
/** The logo and their dozen best photos. Showing Claude every picture they have would cost more and choose worse. */
const best = (pictures: readonly PictureInfo[]) => [
  ...pictures.filter((p) => p.kind === "logo"),
  ...pictures
    .filter((p) => p.kind !== "logo" && !p.off)
    .toSorted((a, b) => worth(b) - worth(a))
    .slice(0, 12),
];
const strong = (pictures: readonly PictureInfo[]) =>
  pictures.filter(
    (p) => p.kind === "photo" && !p.off && p.width * p.height >= 240_000 && Math.min(p.width, p.height) >= 400,
  );
const FEWEST = 5;

const LIMIT = /usage limits?|credit balance|billing/i;
/** The connection to Claude failed before anything was written. */
const OFFLINE = /APIConnection|connection (?:to \S+ )?failed|connection error|fetch failed/i;
/** Why Claude could not do the final check, in words that say what to do about it. */
export function whyStopped(error: unknown): string {
  const said = error instanceof Error ? error.message : "";
  if (LIMIT.test(said))
    return "Your Claude account reached its spending limit before the final check. Raise the limit in the Claude Console, then continue.";
  if (/overloaded|rate.?limit|\b(?:429|529)\b/i.test(said))
    return "Claude was too busy to do the final check. Continue in a minute.";
  return "Claude stopped before the final check was done.";
}
/** The study once a build ends: what it cost, and whether its final check is still owed. */
export function studyAfter(
  study: Study,
  steps: readonly Step[],
  resumed: boolean,
  unfinished: { version: number; why: string } | undefined | "",
): Study {
  const { unfinished: _was, ...kept } = study;
  return {
    ...kept,
    spent: resumed ? [...(study.spent ?? []), ...steps] : steps,
    ...(unfinished ? { unfinished } : {}),
  };
}

/** What a build is asked to do. */
export interface BuildJob {
  readonly id: string;
  readonly request: string;
  readonly fresh: boolean;
  /** Carries on with the newest version's final check instead of making a new one. */
  readonly resume: boolean;
  /** When `claim` took the prototype for this job. */
  readonly began: number;
  /** Set when the job is to show this version to the judges instead of building anything. */
  readonly judge?: number;
}

/** Takes a prototype for one job, so a second one cannot start beside it. Gives back the moment it was taken. */
export async function claim(id: string): Promise<number> {
  const prototype = await getPrototype(id);
  if (isBuilding(prototype.buildingAt)) throw new Problem("Claude is already working on this one.");
  const began = Date.now();
  await db().update(prototypes).set({ buildingAt: began, problem: null }).where(eq(prototypes.id, id));
  return began;
}
export const release = (id: string, began: number) =>
  db()
    .update(prototypes)
    .set({ buildingAt: null })
    .where(and(eq(prototypes.id, id), eq(prototypes.buildingAt, began)));

/**
 * Makes the first version, a small change, or a new direction. It writes down how it is going, and the browser reads
 * that. The prototype has to be claimed first, so only one job runs for it at a time.
 */
export async function build({ id, request, fresh, resume, began }: BuildJob): Promise<void> {
  const d = db();
  const story = storyOf(id);
  const tell = (progress: Progress) => story.add(progress);
  const note = (text: string, more: Omit<Note, "text"> = {}) => tell({ note: { text, ...more } });
  const onThought = (thought: string) => tell({ thought });
  const searching = (photos: readonly Want[]) => {
    if (photos.length) note(`Looking for ${photos.map((p) => `"${p.search}"`).join(", ")}`);
  };
  const offer = (views: readonly Picture[]) =>
    note(
      views.length ? `Found ${views.length} to choose from` : "Nothing suitable turned up, so their own pictures lead",
      { pictures: views.map((v) => v.n) },
    );
  const prototype = await getPrototype(id);
  // Started twice, or taken over by a newer job after this one stalled.
  if (prototype.buildingAt !== began) return;
  try {
    const [row] = await d.select().from(companies).where(eq(companies.id, prototype.companyId));
    const c = found(row, "That company");
    const facts: Facts = {
      name: c.name,
      kind: c.kind,
      city: c.city,
      state: c.state,
      category: c.category,
      description: c.description,
      email: c.email,
      phone: c.phone,
      address: c.address,
    };
    const [last] = await d
      .select()
      .from(prototypeVersions)
      .where(eq(prototypeVersions.prototypeId, id))
      .orderBy(desc(prototypeVersions.number))
      .limit(1);

    let made: { html: string; summary: string; missing: string[] } | undefined;
    let cents = 0;
    const steps: Step[] = [];
    /** Counts what a request cost, under the step it belongs to. */
    const paid = (step: string, spent: Spent) => {
      cents += spent.cents;
      steps.push({ step, model: spent.model, cents: spent.cents, read: spent.read, written: spent.written });
    };
    let pictures: PictureInfo[] = [...(prototype.pictures ?? [])];
    /** Draws a page on every screen size, with our own copies of the pictures. */
    const drawn = (html: string, take: boolean) =>
      look(
        html,
        async (n) => {
          const info = pictures.find((p) => p.n === n);
          const stored = info && (await env.FILES.get(pictureKey(id, n)));
          return stored ? { type: info.type, bytes: new Uint8Array(await stored.arrayBuffer()) } : undefined;
        },
        take,
      );
    const keepPictures = (more: readonly PictureInfo[]) => {
      pictures = [...pictures, ...more];
      return d.update(prototypes).set({ pictures }).where(eq(prototypes.id, id));
    };
    const allowed = () => pictures.filter((p) => !p.off);
    /** Set when the final check could not be done, so the page can say so and offer to carry on. */
    let stopped: string | undefined;
    /**
     * Draws the page on six sizes, then hands it to the designer who also makes revisions: it looks at the page as
     * the judges will, changes whole sections, and sees every change drawn. A first version used to get a single
     * round of small replacements here, and came out needing three or four paid revisions.
     */
    const finish = async (
      first: { html: string; summary: string; missing: string[] },
      usable: readonly Omit<Picture, "base64">[],
      from: { site?: unknown; brief?: Brief } = {},
    ) => {
      let page = first;
      tell({ step: STEPS.check });
      let seen = await drawn(page.html, true);
      const faultsOf = async (html: string, view: typeof seen) => [
        ...weaknesses(html, usable),
        ...(await typeFaults(html)),
        ...(view?.faults ?? []),
      ];
      let weak = await faultsOf(page.html, seen);
      note(
        seen
          ? `Took ${seen.shots.length} screenshots and measured the page on six sizes`
          : "The page could not be drawn on this computer, so nobody has seen it yet. Look at it on a phone too.",
      );
      // The rest of each one says how to fix it.
      const noteEach = (faults: readonly string[]) => {
        for (const one of faults) note(one.split(/[.:](?:\s|$)/)[0]!);
      };
      noteEach(weak);
      if (seen && !weak.length) note("Nothing measured is wrong. Now the designer looks at it as the judges would.");
      tell({ step: STEPS.fix });
      let working = page.html;
      if (seen || weak.length) {
        try {
          const answer = await reworkPage({
            facts,
            ...(from.site ? { site: from.site } : {}),
            ...(from.brief ? { brief: from.brief } : {}),
            html: page.html,
            request: finishing(!!seen),
            missing: page.missing,
            pictures: usable.map((p) => ({ base64: "", ...p })),
            ...(seen ? { shots: seen.shots } : {}),
            faults: weak,
            onThought,
            change: async ({ note: what, sections, edits }) => {
              const result = applyChange(working, sections, edits);
              if ("problem" in result) return result;
              working = result.html;
              note(what);
              const view = await drawn(working, true);
              const faults = await faultsOf(working, view);
              noteEach(faults);
              if (view && !faults.length) note("Drawn again. Nothing measured is wrong, so it looks it over");
              seen = view;
              weak = faults;
              return { faults, ...(view ? { shots: view.shots } : {}) };
            },
            photos: async (wants) => {
              note("It needs a new photo");
              searching(wants);
              const stock = await addStock(id, pictures, wants, working);
              await keepPictures(stock.added);
              offer(stock.views);
              return stock.views;
            },
          });
          paid(STEPS.fix, answer.spent);
          if (working === page.html) note("Nothing needed fixing");
          else page = { ...page, html: working, missing: answer.missing };
        } catch (error) {
          console.error("prototype finish", error instanceof Error ? error.message : "failed");
          stopped = whyStopped(error);
          note(stopped);
          // What it changed before it stopped was drawn and checked, so it is kept.
          if (working !== page.html) page = { ...page, html: working };
        }
      }
      if (weak.length) {
        note(`${weak.length} ${weak.length === 1 ? "thing is" : "things are"} still not right:`);
        noteEach(weak);
        page.summary = `${page.summary} Still to fix: ${weak.map((one) => one.split(/[.:](?:\s|$)/)[0]!).join("; ")}.`;
      } else if (seen) note("Holds up on all six sizes");
      return page;
    };
    /**
     * One designer makes the whole page, or changes one it made, and is shown every drawing of it. What it had
     * when it was cut off is kept, because that was drawn and looked at too.
     */
    const freely = async (o: {
      site: unknown;
      shown: readonly Picture[];
      today?: readonly Shot[];
      ask: string;
      step: string;
      strong: boolean;
      start?: { html: string; missing: readonly string[] };
    }) => {
      let working = o.start?.html ?? "";
      let weak: string[] = [];
      let draws = 0;
      const show = async (html: string) => {
        working = html;
        draws++;
        tell({ html });
        tell({ step: STEPS.check });
        const view = await drawn(html, true);
        weak = [...freeFaults(html, allowed()), ...(await typeFaults(html)), ...(view?.faults ?? [])];
        note(
          view
            ? weak.length
              ? `Drawn on six sizes. ${weak.length} ${weak.length === 1 ? "thing" : "things"} measured wrong`
              : "Drawn on six sizes. Nothing measured is wrong, so it looks it over"
            : "The page could not be drawn on this computer, so it goes by the markup",
        );
        for (const one of weak) note(one.split(/[.:](?:\s|$)/)[0]!);
        tell({ step: o.step });
        return { faults: weak, ...(view ? { shots: view.shots } : {}) };
      };
      const before = o.start ? await show(o.start.html) : undefined;
      if (before) draws = 0;
      let said = { concept: "", summary: "", missing: [...(o.start?.missing ?? [])] };
      try {
        const answer = await studioPage({
          facts,
          site: o.site,
          pictures: o.shown,
          ...(o.today ? { today: o.today } : {}),
          strong: o.strong,
          request: o.ask,
          stock: !!(await photosReady()),
          ...(o.start && before
            ? {
                start: {
                  html: o.start.html,
                  faults: before.faults,
                  missing: o.start.missing,
                  ...(before.shots ? { shots: before.shots } : {}),
                },
              }
            : {}),
          onThought,
          write: async (html) => {
            const from = html.search(/<!doctype html/i);
            const clean = tidy(from > 0 ? html.slice(from) : html);
            if (from < 0 || !/<body\b/i.test(clean) || !/<\/html>/i.test(clean))
              return { problem: "The page was cut off. Send the whole page, from <!doctype html> to </html>." };
            note(draws ? "Wrote the page again" : "Wrote the page");
            return show(clean);
          },
          edit: async (what, edits) => {
            const result = applyEdits(working, edits);
            if ("problem" in result) return result;
            note(what);
            return show(result.html);
          },
          photos: async (wants) => {
            note("It looks for a sample photo");
            searching(wants);
            const stock = await addStock(id, pictures, wants, working);
            await keepPictures(stock.added);
            offer(stock.views);
            return stock.views;
          },
        });
        paid(o.step, answer.spent);
        said = answer;
      } catch (error) {
        const spent = (error as { spent?: Spent }).spent;
        if (spent) paid(o.step, spent);
        // Nothing drawn means nothing to keep.
        if (!draws || !working) throw error;
        console.error("prototype designer", error instanceof Error ? error.message : "failed");
        stopped = whyStopped(error);
        note(stopped);
      }
      if (weak.length)
        said.summary =
          `${said.summary} Still to fix: ${weak.map((one) => one.split(/[.:](?:\s|$)/)[0]!).join("; ")}.`.trim();
      else if (draws) note("Holds up on all six sizes");
      return { html: working, changed: draws > 0, ...said };
    };
    if (resume) {
      if (!last) throw new Problem("There is no version to finish yet.");
      tell({ plan: [STEPS.check, STEPS.fix] });
      const offered = prototype.study?.offered;
      const usable = pictures.filter((one) =>
        offered ? offered.includes(one.n) : one.kind === "logo" || new RegExp(`\\bimage-${one.n}\\b`).test(last.html),
      );
      if (isFree(last.html)) {
        const again = await freely({
          site: prototype.study?.pages ?? [],
          shown: await forClaude(id, usable),
          ask: "Your review of this page was cut short. Carry on with it: look at every picture, name each of the six faults, and fix what you find.",
          step: STEPS.fix,
          strong: false,
          start: { html: last.html, missing: last.missing },
        });
        made = {
          html: again.html,
          summary:
            again.summary || last.summary.replace(/ (?:Still to fix:|The final check did not finish)[\s\S]*$/, ""),
          missing: again.missing,
        };
      } else
        made = await finish(
          {
            html: last.html,
            summary: last.summary.replace(/ (?:Still to fix:|The final check did not finish)[\s\S]*$/, ""),
            missing: last.missing,
          },
          usable,
        );
    } else if (last && !fresh) {
      tell({ plan: [STEPS.change, STEPS.check] });
      tell({ step: STEPS.change });
      // What their own site says, so a change can add a price or a time without making one up. Words stored
      // before tables kept their shape are read again, which is free.
      let words = prototype.study?.pages ?? [];
      if (c.website && prototype.study && prototype.study.at < TABLES_KEPT) {
        const read = await studySite(c.website, () => undefined).catch(() => undefined);
        if (read?.study.pages.length) {
          words = read.study.pages;
          await d
            .update(prototypes)
            .set({ study: { ...prototype.study, pages: words, at: read.study.at } })
            .where(eq(prototypes.id, id));
          note("Read their site again");
        }
      }
      // A stock photo that is not on the page was turned down once. It is not put forward again unseen.
      const kept = pictures.filter(
        (p) => !p.off && (p.kind !== "stock" || new RegExp(`\\bimage-${p.n}\\b`).test(last.html)),
      );
      // A photo can only be chosen well by looking at it: a television, tape on a wall or a stamp is not in its
      // description. So the ones on the page are shown, and the best of the rest, and only the remainder comes in words.
      const onPage = (p: PictureInfo) => new RegExp(`\\bimage-${p.n}\\b`).test(last.html);
      const liked = new Set(prototype.study?.brief?.useOwn ?? []);
      const others = kept
        .filter((p) => p.kind === "photo" && !onPage(p))
        .toSorted((a, b) => Number(liked.has(b.n)) - Number(liked.has(a.n)) || b.width * b.height - a.width * a.height)
        .slice(0, 14);
      const shownNow = new Set([...kept.filter(onPage), ...others].map((p) => p.n));
      const toChoose = [
        ...(await forClaude(
          id,
          kept.filter((p) => shownNow.has(p.n)),
        )),
        ...inWords(kept.filter((p) => !shownNow.has(p.n))),
      ];
      // Pictures the owner has turned down since this page was made come off it, whatever else was asked.
      const gone = pictures.filter((p) => p.off && new RegExp(`\\bimage-${p.n}\\b`).test(last.html));
      const asked = gone.length
        ? `${request}\n\nThe studio owner no longer wants these pictures used: ${gone.map((p) => `image-${p.n}`).join(", ")}. Take every one of them off the page and put a fitting one of the pictures offered here in its place. Where none fits, change the layout so it needs no picture there.`
        : request;
      // One designer does all of it: reads the plan and the page, looks at it drawn, changes it, and looks again.
      let working = last.html;
      let applied = 0;
      const faultsOf = async (html: string, view: Awaited<ReturnType<typeof drawn>>) => [
        ...weaknesses(
          html,
          pictures.filter((p) => !p.off),
        ),
        ...(await typeFaults(html)),
        ...(view?.faults ?? []),
        ...gone
          .filter((p) => new RegExp(`\\bimage-${p.n}\\b`).test(html))
          .map((p) => `image-${p.n} is still on the page, and the studio owner turned it down. Replace it.`),
      ];
      if (isFree(last.html)) {
        const changed = await freely({
          site: words,
          shown: toChoose,
          ask: asked,
          step: STEPS.change,
          strong: false,
          start: { html: last.html, missing: last.missing },
        });
        if (!changed.changed) throw new Problem(`Nothing was changed. ${changed.summary}`);
        made = { html: changed.html, summary: changed.summary, missing: changed.missing };
      } else {
        const before = await drawn(last.html, true);
        note(
          before
            ? `Looked at the page on three screens, in ${before.shots.length} screenshots`
            : "The page could not be drawn on this computer, so it is changed without being seen",
        );
        const answer = await reworkPage({
          facts,
          site: words,
          ...(prototype.study?.brief ? { brief: prototype.study.brief } : {}),
          html: last.html,
          request: asked,
          missing: last.missing,
          pictures: toChoose,
          ...(before ? { shots: before.shots } : {}),
          faults: await faultsOf(last.html, before),
          onThought,
          change: async ({ note: what, sections, edits }) => {
            const result = applyChange(working, sections, edits);
            if ("problem" in result) return result;
            working = result.html;
            applied++;
            note(what);
            tell({ step: STEPS.check });
            const view = await drawn(working, true);
            const faults = await faultsOf(working, view);
            for (const fault of faults) note(fault.split(/[.:](?:\s|$)/)[0]!);
            if (view && !faults.length) note("Drawn again. Nothing measured is wrong, so it looks it over");
            tell({ step: STEPS.change });
            return { faults, ...(view ? { shots: view.shots } : {}) };
          },
          photos: async (wants) => {
            note("It needs a new photo");
            searching(wants);
            const stock = await addStock(id, pictures, wants, working);
            await keepPictures(stock.added);
            offer(stock.views);
            return stock.views;
          },
        });
        paid(STEPS.change, answer.spent);
        if (!applied) throw new Problem(`Nothing was changed. ${answer.summary}`);
        made = { html: working, summary: answer.summary, missing: answer.missing };
      }
    }
    if (!made && !resume) {
      tell({ plan: [STEPS.read, STEPS.build, STEPS.check] });
      tell({ step: STEPS.read });
      let { study } = prototype;
      // Reads the site again for a new direction when the first try came back empty or is from before briefs.
      // Starting over also looks for photos again, which costs nothing: their site may have better ones by now.
      const again = fresh && !!(study?.brief || study?.concept);
      // When you have only just chosen their photos, the site was read minutes ago for that.
      const justChose = !!study?.photosChecked && Date.now() - study.photosChecked < 30 * 60_000;
      let newPhotos = 0;
      if (
        !study ||
        (!justChose && (again || (c.website && (study.pages.length === 0 || !(study.brief || study.concept)))))
      ) {
        const read = await studySite(c.website, (one) => tell({ note: one }));
        if (!again || !study) study = !study || read.study.pages.length > 0 ? read.study : study;
        // Starting over keeps what was decided and takes their words fresh: the site, or how it is read, may have changed.
        else if (read.study.pages.length > 0) study = { ...study, pages: read.study.pages, at: read.study.at };
        if (read.pictures.length) note("Collecting their logo and photos");
        await d.update(prototypes).set({ study }).where(eq(prototypes.id, id));
        const copied = await copyPictures(id, read.pictures, pictures);
        await keepPictures(copied);
        newPhotos = copied.filter((p) => p.kind === "photo").length;
        if (copied.length || read.pictures.length)
          note(copied.length ? `Kept ${copied.length} good enough to use` : "None were good enough to use", {
            pictures: copied.map((p) => p.n),
          });
      }
      // Their photos are for you to judge before anything is paid for. A stamp across a picture or a job from ten
      // years ago is plain to a person, and invisible to a count of pixels.
      if ((!study.photosChecked || newPhotos > 0) && pictures.some((p) => p.kind === "photo")) {
        await d
          .update(prototypes)
          .set({ buildingAt: null, study: { ...study, held: { request, fresh } } })
          .where(eq(prototypes.id, id));
        return;
      }
      if (study.pages.length === 0 && !c.description && !request)
        throw new Problem(
          c.website
            ? "Their website could not be read. Say what they do in the box, then try again."
            : "There is nothing to design from yet. Say what they do in the box, then try again.",
        );
      const { brief: _brief, spent: _spent, held: _held, ...read } = study;
      // The same page is often reached at two addresses. Sending it twice only costs more.
      const texts = new Set<string>();
      const site = read.pages.filter((p) => !texts.has(p.text) && texts.add(p.text));
      const own = await forClaude(id, best(pictures.filter((p) => p.kind !== "stock")));
      // The new page should be the same organization made modern, so the designer sees what they have now.
      let today: Awaited<ReturnType<typeof siteToday>>;
      if (c.website) {
        try {
          today = await siteToday(publicUrl(study.url ?? c.website).href);
          if (today) note("Looked at their site as it is today");
        } catch {
          today = undefined;
        }
      }
      // Little to work with is where judgment matters most, and where the stronger model earned its price.
      const words = site.reduce((sum, page) => sum + page.text.split(/\s+/).length, 0);
      const thin = strong(pictures).length < FEWEST || words < 300;
      note(
        thin
          ? "They give little to work with, so the stronger designer takes it"
          : `The designer has ${own.filter((p) => p.kind !== "logo").length} of their photos to work with`,
        { pictures: own.map((p) => p.n) },
      );
      tell({ step: STEPS.build });
      const answer = await freely({
        site,
        shown: own,
        ...(today ? { today } : {}),
        ask: request,
        step: STEPS.build,
        strong: thin,
      });
      if (answer.concept) note(answer.concept);
      made = { html: answer.html, summary: answer.summary, missing: answer.missing };
      await d
        .update(prototypes)
        .set({
          study: {
            ...read,
            concept: answer.concept,
            offered: pictures
              .filter((p) => !p.off && new RegExp(`\\bimage-${p.n}\\b`).test(answer.html))
              .map((p) => p.n),
          },
        })
        .where(eq(prototypes.id, id));
    }

    if (!made) throw new Problem("Claude's page was incomplete. Try again.");
    if (stopped) made = { ...made, summary: `${made.summary} The final check did not finish.` };
    const number = resume && last ? last.number : (last?.number ?? 0) + 1;
    if (resume && last)
      await d
        .update(prototypeVersions)
        .set({ ...made, costCents: last.costCents + cents })
        .where(and(eq(prototypeVersions.prototypeId, id), eq(prototypeVersions.number, number)));
    else await d.insert(prototypeVersions).values({ prototypeId: id, number, request, costCents: cents, ...made });
    const [now] = await d.select({ study: prototypes.study }).from(prototypes).where(eq(prototypes.id, id));
    await d
      .update(prototypes)
      .set({
        buildingAt: null,
        updatedAt: Date.now(),
        expiresAt: Date.now() + LIFE,
        ...(now?.study
          ? { study: studyAfter(now.study, steps, resume, stopped && { version: number, why: stopped }) }
          : {}),
      })
      .where(eq(prototypes.id, id));
    await log(
      c.id,
      "concept",
      resume
        ? `Prototype version ${number} checked`
        : number === 1
          ? "Prototype made"
          : `Prototype changed, now version ${number}`,
      request.slice(0, 200) || null,
    );
  } catch (error) {
    const problem =
      error instanceof Problem
        ? error.message
        : LIMIT.test(error instanceof Error ? error.message : "")
          ? whyStopped(error)
          : OFFLINE.test(error instanceof Error ? `${error.name} ${error.message}` : "")
            ? "Studio could not reach Claude. Check the internet connection, then try again."
            : "Something went wrong. Please try again.";
    if (!(error instanceof Problem)) console.error("prototype", error);
    await d
      .update(prototypes)
      .set({ buildingAt: null, problem })
      .where(and(eq(prototypes.id, id), eq(prototypes.buildingAt, began)));
  } finally {
    await story.end();
  }
}

/**
 * Shows one version to three judges who do not see each other's answers. It passes only if every one of them
 * gives it a 9 or a 10. What they say is kept with the prototype and its cost is added to the version.
 */
/** Notes that the judges have a version in front of them, so a second run cannot start beside it. */
export async function claimJudging(id: string, version: number): Promise<number> {
  const prototype = await getPrototype(id);
  if (isBuilding(prototype.buildingAt)) throw new Problem("Wait until Claude has finished.");
  if (isJudging(prototype.study)) throw new Problem("The judges are already looking at this one.");
  const since = Date.now();
  const { judgeProblem: _old, ...study } = prototype.study ?? { at: since, url: null, pages: [], colors: [] };
  await db()
    .update(prototypes)
    .set({ study: { ...study, judging: { version, since } } })
    .where(eq(prototypes.id, id));
  return since;
}

/** Ends a judging, with the reason when it did not finish. */
export async function endJudging(id: string, why?: string): Promise<void> {
  const prototype = await getPrototype(id);
  if (!prototype.study) return;
  const { judging: _was, judgeProblem: _old, ...study } = prototype.study;
  await db()
    .update(prototypes)
    .set({ study: why ? { ...study, judgeProblem: why } : study })
    .where(eq(prototypes.id, id));
}

/** The whole of a judging job, from the Workflow or beside a request. It never throws. */
export async function runJudging(id: string, version: number): Promise<void> {
  try {
    await judge(id, version);
    await endJudging(id);
  } catch (error) {
    console.error("judging", error instanceof Error ? error.message : error);
    await endJudging(id, whyStopped(error)).catch(() => undefined);
  }
}

export async function judge(id: string, number: number): Promise<Judging> {
  const d = db();
  const prototype = await getPrototype(id);
  if (isBuilding(prototype.buildingAt)) throw new Problem("Wait until Claude has finished.");
  const [version] = await d
    .select()
    .from(prototypeVersions)
    .where(and(eq(prototypeVersions.prototypeId, id), eq(prototypeVersions.number, number)));
  const page = found(version, "That version");
  const [row] = await d.select().from(companies).where(eq(companies.id, prototype.companyId));
  const c = found(row, "That company");
  const pictures = prototype.pictures ?? [];
  const drawn = await look(page.html, async (n) => {
    const info = pictures.find((p) => p.n === n);
    const stored = info && (await env.FILES.get(pictureKey(id, n)));
    return stored ? { type: info.type, bytes: new Uint8Array(await stored.arrayBuffer()) } : undefined;
  });
  if (!drawn?.shots.length) throw new Problem("The page could not be drawn, so there was nothing to judge. Try again.");
  const ask = (who: string) =>
    judgePage({
      facts: {
        name: c.name,
        kind: c.kind,
        city: c.city,
        state: c.state,
        category: c.category,
        description: c.description,
      },
      ...(prototype.study?.brief?.visitor ? { visitor: prototype.study.brief.visitor } : {}),
      ...(prototype.study?.brief?.style ? { style: prototype.study.brief.style } : {}),
      ...(page.request ? { asked: page.request } : {}),
      shots: drawn.shots,
      who,
    });
  // The first one alone, so that the others can reuse the screenshots it just read.
  const [first, ...others] = JUDGES;
  const answers = [await ask(first.who), ...(await Promise.all(others.map((one) => ask(one.who))))];
  const opinions = answers.map((answer, i) => ({
    judge: JUDGES[i]!.name,
    ...answer.value,
    score: scoreOf(answer.value.problems),
  }));
  const cents = answers.reduce((sum, answer) => sum + answer.cents, 0);
  const judging: Judging = { at: Date.now(), cents, passed: opinions.every((o) => o.score >= PASS), opinions };
  // Read again: a minute has passed, and photos may have been chosen meanwhile.
  const now = await getPrototype(id);
  const study = now.study ?? { at: Date.now(), url: null, pages: [], colors: [] };
  await d
    .update(prototypes)
    .set({ study: { ...study, judged: { ...study.judged, [number]: judging } } })
    .where(eq(prototypes.id, id));
  await d
    .update(prototypeVersions)
    .set({ costCents: sql`${prototypeVersions.costCents} + ${cents}` })
    .where(and(eq(prototypeVersions.prototypeId, id), eq(prototypeVersions.number, number)));
  // A design that passed is ready to show, so the deal says so without being moved by hand.
  if (judging.passed) {
    const moved = await d
      .update(deals)
      .set({ stage: "concept", updatedAt: Date.now() })
      .where(and(eq(deals.companyId, prototype.companyId), eq(deals.stage, "lead")))
      .returning({ id: deals.id });
    if (moved.length)
      await log(prototype.companyId, "stage", `Prototype version ${number} passed judging`, null, "Studio");
  }
  return judging;
}

/** The most photos one prototype keeps, found and added together. */
const MOST_PICTURES = 60;

/**
 * Adds photos you found yourself, for example on their Instagram. They count as the client's own photos, so the
 * next design may use them. Numbers carry on from the pictures already there.
 */
export async function addPhotos(id: string, files: readonly { name: string; data: string }[]): Promise<number> {
  const prototype = await getPrototype(id);
  if (isBuilding(prototype.buildingAt)) throw new Problem("Wait until Claude has finished.");
  const have = prototype.pictures ?? [];
  if (have.length + files.length > MOST_PICTURES)
    throw new Problem(`A prototype keeps at most ${MOST_PICTURES} pictures. Take some out of this batch.`);
  const added: PictureInfo[] = [];
  let n = have.reduce((most, one) => Math.max(most, one.n), 0);
  for (const file of files) {
    const bytes = new Uint8Array(Buffer.from(file.data, "base64"));
    const size = pictureSize(bytes);
    if (!size || size.type === "image/gif") throw new Problem(`${file.name} is not a JPEG, PNG or WebP picture.`);
    if (size.width > 8000 || size.height > 8000)
      throw new Problem(`${file.name} is too large. Keep each side under 8000 pixels.`);
    if (!bigEnough(size)) throw new Problem(`${file.name} is too small to look good on a page.`);
    n += 1;
    await env.FILES.put(pictureKey(id, n), bytes, { httpMetadata: { contentType: size.type } });
    const alt = file.name
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[-_]+/g, " ")
      .trim()
      .slice(0, 120);
    added.push({
      n,
      kind: "photo",
      ...size,
      alt: /^(img|image|photo|dsc|pxl)?[\s\d]*$/i.test(alt) ? "" : alt,
      from: `added:${n}`,
    });
  }
  // Read again: storing took a moment, and the list may have changed meanwhile.
  const now = await getPrototype(id);
  await db()
    .update(prototypes)
    .set({ pictures: [...(now.pictures ?? []), ...added], updatedAt: Date.now() })
    .where(eq(prototypes.id, id));
  return added.length;
}

/**
 * Keeps which of their photos may be used. Gives back the build that was waiting for this, if there was one.
 */
export async function choosePhotos(id: string, off: readonly number[]) {
  const prototype = await getPrototype(id);
  if (isBuilding(prototype.buildingAt)) throw new Problem("Wait until Claude has finished.");
  const pictures = (prototype.pictures ?? []).map((one) =>
    one.kind === "logo" ? one : { ...one, off: off.includes(one.n) },
  );
  const { held, ...study } = prototype.study ?? { at: Date.now(), url: null, pages: [], colors: [] };
  await db()
    .update(prototypes)
    .set({ pictures, study: { ...study, photosChecked: Date.now() } })
    .where(eq(prototypes.id, id));
  return held ?? null;
}

/** Lets anyone with the link see one version. */
export async function share(id: string, version: number): Promise<void> {
  const d = db();
  const prototype = await getPrototype(id);
  const [one] = await d
    .select({ id: prototypeVersions.id })
    .from(prototypeVersions)
    .where(and(eq(prototypeVersions.prototypeId, id), eq(prototypeVersions.number, version)));
  found(one, "That version");
  await d
    .update(prototypes)
    .set({ sharedVersion: version, updatedAt: Date.now(), expiresAt: Date.now() + LIFE })
    .where(eq(prototypes.id, id));
  await d
    .update(deals)
    .set({ stage: "concept", updatedAt: Date.now() })
    .where(and(eq(deals.companyId, prototype.companyId), eq(deals.stage, "lead")));
  await log(prototype.companyId, "concept", `Prototype version ${version} approved to share`);
}

export async function remove(id: string): Promise<void> {
  const prototype = await getPrototype(id);
  const keys = (prototype.pictures ?? []).map((p) => pictureKey(id, p.n));
  await db().delete(prototypes).where(eq(prototypes.id, id));
  if (keys.length) await env.FILES.delete(keys);
}
