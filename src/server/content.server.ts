/**
 * Posts, albums, events, sponsors and their pictures.
 *
 * Studio's own database holds what editors see: drafts, earlier versions, who did what. The content database holds
 * only what is published, and each client site reads it directly, so publishing is one write and a visitor sees the
 * change on their next page view. No site is rebuilt.
 */
import { env } from "cloudflare:workers";
import { and, asc, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";

import * as t from "../db/schema.ts";
import type { Doc, Picture, SiteContent } from "../db/schema.ts";
import { fromHtml, type OldEntry, type OldKind, oldDate, type OldPicture } from "../lib/bring.ts";
import {
  described,
  describedDoc,
  describedPhotos,
  EMPTY,
  isPicture,
  picturesIn,
  slugOf,
  summaryOf,
  toHtml,
  toText,
} from "../lib/doc.ts";
import { APP_URL, base64url, db, Problem, secretToken } from "./core.server.ts";
import { type Actor, enterAsStudio, record } from "./members.server.ts";

type Kind = "post" | "album" | "event" | "sponsor";
const TABLE = { post: t.posts, album: t.albums, event: t.siteEvents, sponsor: t.sponsors } as const;
type Row<K extends Kind> = (typeof TABLE)[K]["$inferSelect"];
const tableOf = (kind: Kind) => TABLE[kind];
const wordOf = (kind: Kind) => kind;
/** The list each kind is kept under: its name in a site's `content`, and its table on the site's database. */
const LIST = { post: "posts", album: "albums", event: "events", sponsor: "sponsors" } as const;
/** What a site without that list is told it lacks. */
const LACKS = { post: "blog", album: "gallery", event: "events page", sponsor: "sponsors page" } as const;

interface Bindings {
  CONTENT: D1Database;
  MEDIA: R2Bucket;
  PHOTOS: ImagesBinding;
  SECRET_KEY: string;
}
const bindings = () => env as unknown as Bindings;

/** Where pictures are read from inside Studio. On a client's site the same files are under /media. */
export const MEDIA_HERE = () => `${APP_URL()}/api/media`;
const MEDIA_THERE = "/media";

// ── The site ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ContentSite {
  id: string;
  slug: string;
  content: SiteContent;
  /** The address its pages are read at: their own domain once live, the preview before. */
  origin: string | null;
}

/** The company's site that has a blog, a gallery, events or sponsors, if it has one. */
export async function contentSite(companyId: string): Promise<ContentSite | null> {
  const sites = await db()
    .select()
    .from(t.sites)
    .where(eq(t.sites.companyId, companyId))
    .orderBy(desc(t.sites.createdAt));
  const site = sites.find((one) => one.slug && one.content && Object.values(LIST).some((list) => one.content![list]));
  if (!site) return null;
  const local = (env as unknown as Record<string, string>).SITE_PREVIEW_ORIGIN;
  const origin =
    local || (site.status === "live" && site.domain ? `https://www.${site.domain}` : (site.previewDeploy?.url ?? null));
  return { id: site.id, slug: site.slug!, content: site.content!, origin: origin?.replace(/\/$/, "") ?? null };
}

async function need(who: Actor, kind: Kind): Promise<ContentSite> {
  const site = await contentSite(who.company.id);
  if (!site || !site.content[LIST[kind]]) throw new Problem(`This site has no ${LACKS[kind]} yet. Ask us to add one.`);
  return site;
}

// ── Reading ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A published entry whose date has not come yet is on their site's database already, and shown from that date on. */
const waiting = (row: { publishedAt: number | null; liveAt: number | null }) =>
  row.liveAt && row.publishedAt && row.publishedAt > Date.now() ? row.publishedAt : null;
const state = (row: { publishedAt: number | null; liveAt: number | null; updatedAt: number }) =>
  !row.liveAt
    ? ("draft" as const)
    : row.updatedAt > row.liveAt
      ? ("changed" as const)
      : waiting(row)
        ? ("scheduled" as const)
        : ("live" as const);

/** Today as a calendar day, where the clients are. */
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

export async function listEntries(companyId: string) {
  const [posts, albums, events, sponsors] = await Promise.all([
    db().select().from(t.posts).where(eq(t.posts.companyId, companyId)).orderBy(desc(t.posts.updatedAt)),
    db().select().from(t.albums).where(eq(t.albums.companyId, companyId)).orderBy(asc(t.albums.position)),
    db().select().from(t.siteEvents).where(eq(t.siteEvents.companyId, companyId)).orderBy(asc(t.siteEvents.startsOn)),
    db().select().from(t.sponsors).where(eq(t.sponsors.companyId, companyId)).orderBy(asc(t.sponsors.position)),
  ]);
  // What is still to come is first, soonest at the top, with any that has no day yet above it. Then what is over,
  // the most recent first. One that runs several days is over after its last day.
  const day = today();
  const over = (e: { startsOn: string | null; endsOn: string | null }) =>
    !!e.startsOn && (e.endsOn ?? e.startsOn) < day;
  const inOrder = [...events.filter((e) => !over(e)), ...events.filter(over).toReversed()];
  return {
    events: inOrder.map((e) => ({
      id: e.id,
      slug: e.slug,
      title: e.title,
      cover: e.cover,
      startsOn: e.startsOn,
      endsOn: e.endsOn,
      time: e.time,
      place: e.place,
      past: over(e),
      state: state(e),
      scheduledFor: waiting(e),
      updatedAt: e.updatedAt,
      updatedBy: e.updatedBy,
    })),
    sponsors: sponsors.map((s) => ({
      id: s.id,
      slug: s.slug,
      title: s.title,
      cover: s.cover,
      link: s.link,
      tier: s.tier,
      note: s.note,
      state: state(s),
      updatedAt: s.updatedAt,
      updatedBy: s.updatedBy,
    })),
    posts: posts.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      summary: p.summary,
      cover: p.cover,
      state: state(p),
      scheduledFor: waiting(p),
      publishedAt: p.publishedAt,
      updatedAt: p.updatedAt,
      updatedBy: p.updatedBy,
    })),
    albums: albums.map((a) => ({
      id: a.id,
      slug: a.slug,
      title: a.title,
      cover: a.cover ?? a.photos[0] ?? null,
      count: a.photos.length,
      state: state(a),
      scheduledFor: waiting(a),
      updatedAt: a.updatedAt,
      updatedBy: a.updatedBy,
    })),
  };
}

async function entry<K extends Kind>(kind: K, companyId: string, id: string) {
  const table = tableOf(kind);
  const [row] = await db()
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.companyId, companyId)));
  if (!row) throw new Problem(`That ${wordOf(kind)} no longer exists.`);
  return row as Row<K>;
}

export async function getEntry(who: Actor, kind: Kind, id: string) {
  const row = await entry(kind, who.company.id, id);
  const site = await need(who, kind);
  const path = site.content[LIST[kind]]!;
  // A sponsor has no page of its own: its address is the page they are all listed on, and it has no preview.
  const own = kind !== "sponsor";
  return {
    ...row,
    state: state(row),
    /** When it goes on their site, for one published ahead of time. */
    scheduledFor: waiting(row),
    /** The page on their site, once it is there. */
    address: site.origin && row.liveAt && !waiting(row) ? `${site.origin}${path}${own ? `${row.slug}/` : ""}` : null,
    /** The same page drawn from the draft, for the preview beside the editor. Good for an hour. */
    preview:
      site.origin && own
        ? `${site.origin}${path}${row.slug || "draft"}/?draft=${await draftToken(kind, row.id)}`
        : null,
  };
}

// ── Writing ──────────────────────────────────────────────────────────────────────────────────────────────────────

async function freeSlug(kind: Kind, site: string, wanted: string, except?: string): Promise<string> {
  const table = tableOf(kind);
  const base = wanted || wordOf(kind);
  const taken = new Set(
    (
      await db()
        .select({ slug: table.slug })
        .from(table)
        .where(and(eq(table.site, site), except ? ne(table.id, except) : undefined))
    ).map((row) => row.slug),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

export async function createEntry(who: Actor, kind: Kind): Promise<string> {
  const site = await need(who, kind);
  const table = tableOf(kind);
  // A new one starts with an address nobody will see: it takes its title's as soon as it has a title.
  const slug = await freeSlug(kind, site.slug, `untitled-${crypto.randomUUID().slice(0, 8)}`);
  // A new album goes first: the newest work is what a visitor should meet.
  const [first] =
    kind === "album"
      ? await db()
          .select({ n: sql<number>`min(position)` })
          .from(t.albums)
          .where(eq(t.albums.companyId, who.company.id))
      : [];
  // A new sponsor goes last: the ones already listed keep their places.
  const [last] =
    kind === "sponsor"
      ? await db()
          .select({ n: sql<number>`max(position)` })
          .from(t.sponsors)
          .where(eq(t.sponsors.companyId, who.company.id))
      : [];
  const own = {
    post: { author: who.role === "studio" ? null : who.name },
    album: { position: (first?.n ?? 1) - 1 },
    event: {},
    sponsor: { position: (last?.n ?? 0) + 1 },
  }[kind];
  const [row] = await db()
    .insert(table)
    .values({ companyId: who.company.id, site: site.slug, slug, doc: EMPTY, updatedBy: who.name, ...own } as never)
    .returning({ id: table.id });
  return row!.id;
}

export interface Draft {
  title: string;
  summary: string;
  doc: Doc;
  cover: Picture | null;
  author?: string | null;
  town?: string | null;
  year?: string | null;
  kind?: string | null;
  photos?: Picture[];
  /** An event's days, each a calendar day as text: "2027-08-27". */
  startsOn?: string | null;
  endsOn?: string | null;
  time?: string | null;
  place?: string | null;
  address?: string | null;
  /** An event's sign-up page, or a sponsor's own website. */
  link?: string | null;
  linkLabel?: string | null;
  tier?: string | null;
  note?: string | null;
}

/** A few words as they are kept: trimmed, no longer than `most`, and nothing at all when empty. */
const short = (value: string | null | undefined, most: number) => value?.trim().slice(0, most) || null;

/** A calendar day as it is kept, or nothing when what came is not one. */
function dayOf(value: string | null | undefined): string | null {
  const day = value?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const at = new Date(`${day}T12:00:00Z`);
  // The 31st of a month that has 30 days is read as the 1st of the next one, which is not what was written.
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? day : null;
}

/** A web address as it was typed. One without its start, "www.acme.com", is taken to mean https://www.acme.com. */
function linkOf(value: string | null | undefined): string | null {
  const link = value?.trim().slice(0, 500) ?? "";
  if (!link) return null;
  return !/^[a-z][a-z0-9+-]*:/i.test(link) && /^[^\s/]+\.[^\s]+$/.test(link) ? `https://${link}` : link;
}

/** Whether a link leads to a page on the web, which is the only kind a site's button is given. */
function onTheWeb(link: string): boolean {
  if (!/^https?:\/\//i.test(link)) return false;
  try {
    return !!new URL(link).hostname;
  } catch {
    return false;
  }
}

/** A document nobody has written in. */
const blank = (doc: Doc) => (doc.content ?? []).every((node) => node.type === "paragraph" && !node.content?.length);

const snapshotOf = (row: Record<string, unknown>) => ({
  title: row.title,
  summary: row.summary,
  doc: row.doc,
  cover: row.cover,
  author: row.author,
  town: row.town,
  year: row.year,
  kind: row.kind,
  photos: row.photos,
  startsOn: row.startsOn,
  endsOn: row.endsOn,
  time: row.time,
  place: row.place,
  address: row.address,
  link: row.link,
  linkLabel: row.linkLabel,
  tier: row.tier,
  note: row.note,
});

/** Keeps the state just saved. One sitting by one person is one version, so the list stays readable. */
async function keep(kind: Kind, entryId: string, snapshot: Record<string, unknown>, who: string, published: boolean) {
  const [latest] = await db()
    .select()
    .from(t.versions)
    .where(eq(t.versions.entryId, entryId))
    .orderBy(desc(t.versions.createdAt))
    .limit(1);
  const sameSitting =
    latest && !latest.published && !published && latest.who === who && Date.now() - latest.createdAt < 10 * 60_000;
  if (sameSitting) await db().update(t.versions).set({ snapshot }).where(eq(t.versions.id, latest.id));
  else await db().insert(t.versions).values({ of: kind, entryId, snapshot, who, published });
  // The newest fifty are plenty to undo a mistake.
  const old = await db()
    .select({ id: t.versions.id })
    .from(t.versions)
    .where(eq(t.versions.entryId, entryId))
    .orderBy(desc(t.versions.createdAt))
    .limit(50)
    .offset(50);
  if (old.length)
    await db()
      .delete(t.versions)
      .where(
        inArray(
          t.versions.id,
          old.map((one) => one.id),
        ),
      );
}

/** Saves the draft. Nothing on the site changes. */
export async function saveEntry(who: Actor, kind: Kind, id: string, draft: Draft) {
  const row = await entry(kind, who.company.id, id);
  const table = tableOf(kind);
  const title = draft.title.trim().slice(0, 140);
  // The address follows the title until the first time it is published. After that it never moves, so links keep working.
  const slug = row.publishedAt ? row.slug : await freeSlug(kind, row.site, slugOf(title), id);
  const photos = (draft.photos ?? []).filter(isPicture).slice(0, 300);
  // What only this kind has. A link is kept as typed, right or not, so a save never fails halfway through typing
  // one: publishing is where it has to be right.
  const own = {
    post: () => ({ author: short(draft.author, 80) }),
    album: () => ({ town: short(draft.town, 80), year: short(draft.year, 20), kind: short(draft.kind, 80), photos }),
    event: () => ({
      startsOn: dayOf(draft.startsOn),
      endsOn: dayOf(draft.endsOn),
      time: short(draft.time, 80),
      place: short(draft.place, 140),
      address: short(draft.address, 200),
      link: linkOf(draft.link),
      linkLabel: short(draft.linkLabel, 40),
    }),
    sponsor: () => ({ link: linkOf(draft.link), tier: short(draft.tier, 80), note: short(draft.note, 140) }),
  }[kind]();
  const values = {
    title,
    slug,
    // A sponsor is a name, a logo and a few words: nothing is written about it at length.
    summary: kind === "sponsor" ? "" : draft.summary.trim().slice(0, 300),
    doc: kind === "sponsor" ? EMPTY : draft.doc,
    cover: draft.cover && isPicture(draft.cover) ? draft.cover : null,
    // Always later than the moment it last went on the site, even when saved within the same millisecond: a save
    // after publishing is a change not yet published, and `state` tells the two apart by these two times alone.
    updatedAt: Math.max(Date.now(), (row.liveAt ?? 0) + 1),
    updatedBy: who.name,
    ...own,
  };
  await db()
    .update(table)
    .set(values as never)
    .where(eq(table.id, id));
  await keep(kind, id, snapshotOf({ ...row, ...values }), who.name, false);
  // One line a sitting, not one a keystroke.
  const [said] = await db()
    .select({ id: t.activity.id })
    .from(t.activity)
    .where(
      and(
        eq(t.activity.companyId, who.company.id),
        eq(t.activity.who, who.name),
        eq(t.activity.kind, `${kind}:${id}`),
        sql`${t.activity.createdAt} > ${Date.now() - 30 * 60_000}`,
      ),
    )
    .limit(1);
  if (!said && title) await record(who, `${kind}:${id}`, `edited the ${wordOf(kind)} ${title}`);
  return { slug, state: state({ ...row, updatedAt: values.updatedAt }) };
}

/** What stands between a draft and the site, in words for the person writing it. Empty when it is ready. */
export function missing(
  kind: Kind,
  row: {
    title: string;
    doc: Doc;
    photos?: Picture[];
    cover: Picture | null;
    startsOn?: string | null;
    endsOn?: string | null;
    link?: string | null;
  },
): string[] {
  const gaps: string[] = [];
  // A sponsor's name can be as short as "3M".
  if (kind === "sponsor" ? !row.title.trim() : row.title.trim().length < 3)
    gaps.push(kind === "sponsor" ? "Give the sponsor a name." : "Give it a title.");
  if (kind === "post" && summaryOf(row.doc).length < 20) gaps.push("Write a few sentences first.");
  if (kind === "album" && (row.photos?.length ?? 0) < 1) gaps.push("Add at least one photo.");
  if (kind === "event" && !row.startsOn) gaps.push("Choose the day it is on.");
  if (kind === "event" && row.startsOn && row.endsOn && row.endsOn < row.startsOn)
    gaps.push("The day it ends is before the day it starts.");
  if ((kind === "event" || kind === "sponsor") && row.link && !onTheWeb(row.link))
    gaps.push("The link has to be a web address, such as https://www.example.com.");
  // A photo without a description does not hold up publishing: it goes out with its caption or the title as its words.
  return gaps;
}

/**
 * Puts the draft, as it is now, on their site. With `at`, a time still to come, it is written to the site's
 * database now and the site starts showing it at that time: nothing has to run when the moment arrives.
 */
export async function publishEntry(who: Actor, kind: Kind, id: string, at?: number) {
  const row = await entry(kind, who.company.id, id);
  const gaps = missing(kind, row as never);
  if (gaps.length) throw new Problem(gaps.join(" "));
  const now = Date.now();
  const shown = !!row.liveAt && !!row.publishedAt && row.publishedAt <= now;
  // A sponsor is one line on a page of them, not news with a day to come out on.
  if (at !== undefined && kind === "sponsor")
    throw new Problem("A sponsor goes on your site at once, not at a set time.");
  if (at !== undefined) {
    if (shown)
      throw new Problem(
        `This ${wordOf(kind)} is already on your site. Take it off the site first to set a later time.`,
      );
    if (at < now + 60_000) throw new Problem("Choose a time that is still to come.");
    if (at > now + 2 * 365 * 86_400_000) throw new Problem("Choose a time within the next two years.");
  }
  // The date a visitor sees is the first day it was shown, and stays that through later changes.
  const publishedAt = at ?? (row.publishedAt && row.publishedAt <= now ? row.publishedAt : now);
  // An event is whole without a write-up: its day, its place and its link say what a visitor needs.
  const body = kind === "event" && blank(row.doc) ? "" : toHtml(describedDoc(row.doc, row.title), MEDIA_THERE);
  const summary = row.summary || summaryOf(row.doc);
  const content = bindings().CONTENT;
  if (kind === "event") {
    const event = row as Row<"event">;
    await content
      .prepare(
        "insert or replace into events (site, slug, title, summary, body, cover, startsOn, endsOn, time, place, address, link, linkLabel, publishedAt, updatedAt) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        event.site,
        event.slug,
        event.title,
        summary,
        body,
        event.cover ? JSON.stringify(described(event.cover, event.title)) : null,
        event.startsOn,
        event.endsOn,
        event.time,
        event.place,
        event.address,
        event.link,
        event.linkLabel,
        publishedAt,
        now,
      )
      .run();
  } else if (kind === "sponsor") {
    const sponsor = row as Row<"sponsor">;
    await content
      .prepare(
        "insert or replace into sponsors (site, slug, title, logo, link, tier, note, position, publishedAt, updatedAt) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        sponsor.site,
        sponsor.slug,
        sponsor.title,
        // A logo nobody described is read out as the sponsor's name.
        sponsor.cover ? JSON.stringify(described(sponsor.cover, sponsor.title)) : null,
        sponsor.link,
        sponsor.tier,
        sponsor.note,
        sponsor.position,
        publishedAt,
        now,
      )
      .run();
  } else if (kind === "post") {
    const post = row as Row<"post">;
    await content
      .prepare(
        "insert or replace into posts (site, slug, title, summary, body, cover, author, publishedAt, updatedAt) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        post.site,
        post.slug,
        post.title,
        summary,
        body,
        post.cover ? JSON.stringify(described(post.cover, post.title)) : null,
        post.author,
        publishedAt,
        now,
      )
      .run();
  } else {
    const album = row as Row<"album">;
    const photos = describedPhotos(album.photos, album.title);
    const cover = photos.find((p) => p.id === album.cover?.id) ?? photos[0] ?? null;
    await content
      .prepare(
        "insert or replace into albums (site, slug, title, summary, body, cover, town, year, kind, position, photos, publishedAt, updatedAt) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        album.site,
        album.slug,
        album.title,
        summary,
        body,
        cover ? JSON.stringify(cover) : null,
        album.town,
        album.year,
        album.kind,
        album.position,
        JSON.stringify(photos),
        publishedAt,
        now,
      )
      .run();
  }
  const table = tableOf(kind);
  // liveAt and updatedAt are the same moment, so the page reads "on your site" and not "changes not yet published".
  await db().update(table).set({ publishedAt, liveAt: now, updatedAt: now }).where(eq(table.id, id));
  await keep(kind, id, snapshotOf(row), who.name, true);
  await record(
    who,
    kind,
    at
      ? `scheduled the ${wordOf(kind)} ${row.title} for ${new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" })}`
      : `${row.liveAt && !waiting(row) ? "published changes to" : kind === "sponsor" ? "added" : "published"} the ${wordOf(kind)} ${row.title}`,
  );
}

/** Takes it off the site. The draft stays. */
export async function unpublishEntry(who: Actor, kind: Kind, id: string) {
  const row = await entry(kind, who.company.id, id);
  if (!row.liveAt) return;
  await bindings()
    .CONTENT.prepare(`delete from ${LIST[kind]} where site = ? and slug = ?`)
    .bind(row.site, row.slug)
    .run();
  const table = tableOf(kind);
  await db().update(table).set({ liveAt: null }).where(eq(table.id, id));
  await record(who, kind, `took the ${wordOf(kind)} ${row.title} off the site`);
}

export async function removeEntry(who: Actor, kind: Kind, id: string) {
  const row = await entry(kind, who.company.id, id);
  if (row.liveAt)
    await bindings()
      .CONTENT.prepare(`delete from ${LIST[kind]} where site = ? and slug = ?`)
      .bind(row.site, row.slug)
      .run();
  const table = tableOf(kind);
  await db().delete(table).where(eq(table.id, id));
  await db().delete(t.versions).where(eq(t.versions.entryId, id));
  if (row.title) await record(who, kind, `deleted the ${wordOf(kind)} ${row.title}`);
}

/** The order albums, or sponsors, are shown in. Published ones move on the site at once. */
async function reorder(who: Actor, kind: "album" | "sponsor", ids: string[]) {
  const table = kind === "album" ? t.albums : t.sponsors;
  const mine = await db()
    .select({ id: table.id, site: table.site, slug: table.slug, position: table.position, liveAt: table.liveAt })
    .from(table)
    .where(eq(table.companyId, who.company.id));
  const byId = new Map(mine.map((one) => [one.id, one]));
  let position = 0;
  for (const id of ids) {
    const one = byId.get(id);
    if (!one) continue;
    position++;
    if (one.position === position) continue;
    await db().update(table).set({ position }).where(eq(table.id, id));
    if (one.liveAt)
      await bindings()
        .CONTENT.prepare(`update ${LIST[kind]} set position = ? where site = ? and slug = ?`)
        .bind(position, one.site, one.slug)
        .run();
  }
  await record(who, kind, `changed the order of the ${LIST[kind]}`);
}
export const orderAlbums = (who: Actor, ids: string[]) => reorder(who, "album", ids);
export const orderSponsors = (who: Actor, ids: string[]) => reorder(who, "sponsor", ids);

export async function listVersions(who: Actor, kind: Kind, id: string) {
  await entry(kind, who.company.id, id);
  const rows = await db()
    .select()
    .from(t.versions)
    .where(eq(t.versions.entryId, id))
    .orderBy(desc(t.versions.createdAt))
    .limit(50);
  return rows.map((row) => ({
    id: row.id,
    who: row.who,
    at: row.createdAt,
    published: row.published,
    title: String(row.snapshot.title ?? ""),
    // Enough to tell two versions apart at a glance without opening either.
    words: toText((row.snapshot.doc as Doc | undefined) ?? EMPTY)
      .split(/\s+/)
      .filter(Boolean).length,
    photos: Array.isArray(row.snapshot.photos)
      ? row.snapshot.photos.length
      : picturesIn((row.snapshot.doc as Doc | undefined) ?? EMPTY).length,
  }));
}

/** Makes an earlier version the draft again. The site changes only when that draft is published. */
export async function restoreVersion(who: Actor, kind: Kind, id: string, versionId: string) {
  const row = await entry(kind, who.company.id, id);
  const [version] = await db()
    .select()
    .from(t.versions)
    .where(and(eq(t.versions.id, versionId), eq(t.versions.entryId, id)));
  if (!version) throw new Problem("That version is no longer kept.");
  const s = version.snapshot as unknown as Draft;
  await saveEntry(who, kind, id, {
    title: s.title ?? row.title,
    summary: s.summary ?? "",
    doc: s.doc ?? EMPTY,
    cover: s.cover ?? null,
    author: s.author,
    town: s.town,
    year: s.year,
    kind: s.kind,
    photos: s.photos,
    startsOn: s.startsOn,
    endsOn: s.endsOn,
    time: s.time,
    place: s.place,
    address: s.address,
    link: s.link,
    linkLabel: s.linkLabel,
    tier: s.tier,
    note: s.note,
  });
  await record(who, kind, `brought back an earlier version of the ${wordOf(kind)} ${row.title}`);
}

// ── Pictures ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The widths a page asks for. A photo is never made larger than it arrived. */
// 720 is the step a phone asks for: a 412-wide screen at 1.75 density wants 721, and without it took the 960 file.
const WIDTHS = [480, 720, 960, 1600, 2400];
const MAX_BYTES = 20 * 1024 * 1024;
const KINDS = /^image\/(jpeg|png|webp|avif|heic|heif|gif)$/;

const streamOf = (bytes: ArrayBuffer) => new Blob([bytes]).stream();

/** Takes one uploaded photo, makes its sizes once, and keeps them. Returns what a post or album stores. */
export async function addPicture(who: Actor, file: File): Promise<Picture> {
  const site = await contentSite(who.company.id);
  if (!site) throw new Problem("This site has no blog or gallery yet.");
  if (!KINDS.test(file.type) && !/\.(jpe?g|png|webp|avif|heic|heif|gif)$/i.test(file.name))
    throw new Problem(`${file.name} is not a photo this page can use. Use a JPEG, PNG, HEIC or WebP file.`);
  if (file.size > MAX_BYTES)
    throw new Problem(`${file.name} is larger than 20 MB. Export a smaller copy and try again.`);
  const [count] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(t.media)
    .where(eq(t.media.companyId, who.company.id));
  if ((count?.n ?? 0) >= 5000)
    throw new Problem("This account holds 5,000 photos, which is the most it can. Email us.");
  const bytes = await file.arrayBuffer();
  const photos = bindings().PHOTOS;
  let original: { width: number; height: number };
  try {
    const info = await photos.info(streamOf(bytes));
    if (!("width" in info)) throw new Error("no size");
    original = info;
  } catch {
    throw new Problem(`${file.name} could not be read as a photo. It may be damaged.`);
  }
  // Phones store some photos sideways with a note to turn them; the longer stored side is what limits the sizes.
  const widest = Math.max(original.width, original.height);
  const widths = WIDTHS.filter((width) => width <= widest);
  if (!widths.length) widths.push(Math.max(original.width, 1));
  const id = crypto.randomUUID();
  let size = { width: 0, height: 0 };
  let total = 0;
  for (const width of widths) {
    const made = await photos
      .input(streamOf(bytes))
      .transform({ width, fit: "scale-down" })
      .output({ format: "image/webp", quality: 82 });
    const out = await made.response().arrayBuffer();
    total += out.byteLength;
    await bindings().MEDIA.put(`${site.slug}/${id}/${width}.webp`, out, {
      httpMetadata: { contentType: "image/webp", cacheControl: "public, max-age=31536000, immutable" },
    });
    if (width === widths.at(-1)) {
      const info = await photos.info(streamOf(out));
      if ("width" in info) size = { width: info.width, height: info.height };
    }
  }
  if (!size.width)
    size = { width: widths.at(-1)!, height: Math.round((widths.at(-1)! * original.height) / original.width) };
  await db()
    .insert(t.media)
    .values({
      id,
      companyId: who.company.id,
      site: site.slug,
      name: file.name.slice(0, 200),
      ...size,
      widths,
      bytes: total,
      who: who.name,
    });
  return { id, ...size, alt: "", widths };
}

// ── Bringing in an old site's articles, projects, events and sponsors ────────────────────────────────────────────

/**
 * A site's workup carries the client's old articles, projects, events and sponsors over as a file, content.json, with
 * their pictures already made in every size and deployed with the preview. Studio's own person brings them in from the client's
 * content page: each picture's files are copied as they are (no second round of compression), each body is read back
 * into the editor's document, and each entry is put on the site with the date it first had.
 *
 * It is done one picture and one entry at a time, called by the page, so no single request does more work than a
 * Worker allows and a run that stops halfway is finished by running it again: what is already here is left alone.
 */
const OLD_NAME = /^[A-Za-z0-9_-]{1,80}$/;
const OLD_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export { oldPictures } from "../lib/bring.ts";
export type { OldEntry, OldPicture } from "../lib/bring.ts";

function studioOnly(who: Actor) {
  if (who.role !== "studio") throw new Problem("Only Studio can bring in a site's old content.");
}

const importName = (old: string) => `import:${old}`;

/** Copies one picture of the old site into this company's pictures. Asked again, it answers with the copy it made. */
export async function bringPicture(who: Actor, old: OldPicture): Promise<Picture> {
  studioOnly(who);
  const site = await contentSite(who.company.id);
  if (!site) throw new Problem("This site has no blog or gallery yet.");
  if (!site.origin) throw new Problem("This site has no preview yet, so there is nowhere to copy its pictures from.");
  const widths = [...new Set(old.widths)]
    .filter((w) => Number.isInteger(w) && w > 0 && w <= 5000)
    .sort((a, b) => a - b);
  if (!OLD_NAME.test(old.id) || !widths.length || widths.length > 8)
    throw new Problem(`The picture ${String(old.id).slice(0, 80)} is not written as this page expects.`);
  const [had] = await db()
    .select()
    .from(t.media)
    .where(and(eq(t.media.companyId, who.company.id), eq(t.media.name, importName(old.id))));
  if (had) return { id: had.id, width: had.width, height: had.height, alt: "", widths: had.widths };
  const id = crypto.randomUUID();
  let total = 0;
  for (const width of widths) {
    const from = `${site.origin}/media/${old.id}/${width}.webp`;
    // One more try after a moment: a preview that has just been deployed sometimes drops a request.
    let why = "";
    const ask = () =>
      fetch(from, { redirect: "manual" }).catch((error: unknown) => {
        why = error instanceof Error ? error.message : String(error);
        return null;
      });
    let response = await ask();
    if (!response?.ok) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      response = await ask();
    }
    const type = response?.headers.get("content-type") ?? "";
    if (!response?.ok || !type.startsWith("image/webp"))
      throw new Problem(
        `The picture ${old.id} could not be read at ${width} wide from the site's preview (${response ? `it answered ${response.status} ${type}` : why || "no answer"}).`,
      );
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) throw new Problem(`The picture ${old.id} is larger than 20 MB.`);
    total += bytes.byteLength;
    await bindings().MEDIA.put(`${site.slug}/${id}/${width}.webp`, bytes, {
      httpMetadata: { contentType: "image/webp", cacheControl: "public, max-age=31536000, immutable" },
    });
  }
  const size = { width: Math.round(old.width), height: Math.round(old.height) };
  if (!(size.width > 0 && size.height > 0)) throw new Problem(`The picture ${old.id} has no size.`);
  await db()
    .insert(t.media)
    .values({
      id,
      companyId: who.company.id,
      site: site.slug,
      name: importName(old.id),
      ...size,
      widths,
      bytes: total,
      who: who.name,
    });
  return { id, ...size, alt: "", widths };
}

/**
 * Brings in one article, project, event or sponsor and puts it on the site, dated as it was. `kept` gives, for each old
 * picture name, the copy bringPicture made. An entry whose address is already taken is left as it is.
 */
export async function bringEntry(who: Actor, kind: OldKind, old: OldEntry, kept: Record<string, Picture>) {
  studioOnly(who);
  const site = await contentSite(who.company.id);
  if (!site?.content[LIST[kind]])
    throw new Problem(`This site has no ${LACKS[kind]} switched on. Switch it on in the site's settings first.`);
  const table = tableOf(kind);
  const title = old.title.trim().slice(0, 140);
  // A sponsor's name can be as short as "3M".
  if (!OLD_SLUG.test(old.slug) || old.slug.length > 80 || title.length < (kind === "sponsor" ? 1 : 3))
    throw new Problem(`The ${wordOf(kind)} ${String(old.slug).slice(0, 80)} is not written as this page expects.`);
  const [had] = await db()
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.site, site.slug), eq(table.slug, old.slug)));
  if (had) return { id: had.id, brought: false };
  const mine = (p: OldPicture | null | undefined): Picture | null => {
    const found = p && kept[p.id];
    if (!found || !isPicture(found)) return null;
    const caption = p.caption?.trim().slice(0, 300);
    return { ...found, alt: (p.alt ?? "").trim().slice(0, 300), ...(caption ? { caption } : {}) };
  };
  // A sponsor's picture is its logo, kept where every other kind keeps its cover.
  const front = kind === "sponsor" ? (old.logo ?? old.cover) : old.cover;
  const cover = mine(front);
  // Brought in without it, it would be left as it is the next time and never get it.
  if (front && !cover)
    throw new Problem(`${title}: its ${kind === "sponsor" ? "logo" : "cover"} ${front.id} was not copied first.`);
  const doc = kind === "sponsor" ? EMPTY : fromHtml(old.body ?? "", (name) => kept[name]);
  const photos = (old.photos ?? []).flatMap((p) => mine(p) ?? []).slice(0, 300);
  const first = oldDate(old.publishedAt);
  const at = Number.isInteger(first) && first > 0 && first < Date.now() ? first : Date.now();
  // A sponsor the file gives no place goes last, as a new one does.
  const [last] =
    kind === "sponsor" && !Number.isInteger(old.position)
      ? await db()
          .select({ n: sql<number>`max(position)` })
          .from(t.sponsors)
          .where(eq(t.sponsors.companyId, who.company.id))
      : [];
  const own = {
    post: () => ({ author: short(old.author, 80) }),
    album: () => ({
      town: short(old.town, 80),
      year: short(old.year, 20),
      kind: short(old.kind, 80),
      position: Number.isInteger(old.position) ? old.position! : 0,
      photos,
    }),
    event: () => ({
      startsOn: dayOf(old.startsOn),
      endsOn: dayOf(old.endsOn),
      time: short(old.time, 80),
      place: short(old.place, 140),
      address: short(old.address, 200),
      link: linkOf(old.link),
      linkLabel: short(old.linkLabel, 40),
    }),
    sponsor: () => ({
      link: linkOf(old.link),
      tier: short(old.tier, 80),
      note: short(old.note, 140),
      position: Number.isInteger(old.position) ? old.position! : (last?.n ?? 0) + 1,
    }),
  }[kind]();
  const row = {
    companyId: who.company.id,
    site: site.slug,
    slug: old.slug,
    title,
    summary: kind === "sponsor" ? "" : (old.summary ?? "").trim().slice(0, 300),
    doc,
    cover,
    // Set before it is published, so the site shows the day it first went up on the old site, and its address stays.
    publishedAt: at,
    createdAt: at,
    updatedBy: who.name,
    ...own,
  };
  const gaps = missing(kind, { title, doc, photos, cover, ...own });
  if (gaps.length) throw new Problem(`${title}: ${gaps.join(" ")}`);
  const [made] = await db()
    .insert(table)
    .values(row as never)
    .returning({ id: table.id });
  await publishEntry(who, kind, made!.id);
  return { id: made!.id, brought: true };
}

/** One size of one picture, for Studio's own pages. Anyone may read it who has its address, as on the client's site. */
export async function pictureFile(id: string, width: number): Promise<Response> {
  const [row] = await db().select({ site: t.media.site }).from(t.media).where(eq(t.media.id, id));
  const object = row && (await bindings().MEDIA.get(`${row.site}/${id}/${width}.webp`));
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "content-type": "image/webp",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}

// ── What a site's pages ask Studio for ───────────────────────────────────────────────────────────────────────────

async function sign(text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(bindings().SECRET_KEY)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`draft:${text}`))));
}

/** The kinds with a page of their own on a site. A sponsor has none, so there is no draft of one to read. */
type Paged = Exclude<Kind, "sponsor">;

/** Lets a site's page read one draft for an hour. It names the draft, so it opens nothing else. */
export async function draftToken(kind: Paged, id: string): Promise<string> {
  const payload = `${kind}.${id}.${Date.now() + 60 * 60_000}`;
  return `${payload}.${await sign(payload)}`;
}

/** The draft as a site's page expects a published row, for the preview. */
export async function draftRow(token: string): Promise<{ kind: Paged; row: Record<string, unknown> } | null> {
  const at = token.lastIndexOf(".");
  const payload = token.slice(0, at);
  const [kind, id, until] = payload.split(".");
  if ((kind !== "post" && kind !== "album" && kind !== "event") || !id || Number(until) < Date.now()) return null;
  if (token.slice(at + 1) !== (await sign(payload))) return null;
  const table = tableOf(kind);
  const [row] = await db().select().from(table).where(eq(table.id, id));
  if (!row) return null;
  const now = Date.now();
  // Pictures in a draft are read from Studio, where they already are whether or not the site has been deployed since.
  const base = MEDIA_HERE();
  const shared = {
    site: row.site,
    slug: row.slug,
    title: row.title || "Untitled",
    summary: row.summary || summaryOf(row.doc),
    body: toHtml(describedDoc(row.doc, row.title || "Untitled"), base),
    publishedAt: row.publishedAt ?? now,
    updatedAt: now,
    /** Tells the site's page where this row's pictures are. */
    media: base,
  };
  if (kind === "event") {
    const event = row as Row<"event">;
    return {
      kind,
      row: {
        ...shared,
        // Nothing has been written yet in a new one, and its page should say so by being empty.
        body: blank(event.doc) ? "" : shared.body,
        cover: event.cover ? JSON.stringify(described(event.cover, shared.title)) : null,
        // The site's page expects a day. A draft that has none yet is drawn as if it were today.
        startsOn: event.startsOn ?? today(),
        endsOn: event.endsOn,
        time: event.time,
        place: event.place,
        address: event.address,
        link: event.link && onTheWeb(event.link) ? event.link : null,
        linkLabel: event.linkLabel,
      },
    };
  }
  if (kind === "post") {
    const post = row as Row<"post">;
    return {
      kind,
      row: {
        ...shared,
        cover: post.cover ? JSON.stringify(described(post.cover, shared.title)) : null,
        author: post.author,
      },
    };
  }
  const album = row as Row<"album">;
  const photos = describedPhotos(album.photos, shared.title);
  const cover = photos.find((p) => p.id === album.cover?.id) ?? photos[0] ?? null;
  return {
    kind,
    row: {
      ...shared,
      cover: cover ? JSON.stringify(cover) : null,
      town: album.town,
      year: album.year,
      kind: album.kind,
      position: album.position,
      photos: JSON.stringify(photos),
    },
  };
}

/** Published rows over HTTP, for a site run on this machine. Deployed sites read the database themselves. */
export type Published = (typeof LIST)[Kind];
export async function publishedRows(site: string, what: Published, slug?: string): Promise<unknown> {
  const content = bindings().CONTENT;
  const order = { posts: "publishedAt desc", albums: "position asc", events: "startsOn asc", sponsors: "position asc" }[
    what
  ];
  // One published for a later time is not there until that time.
  const now = Date.now();
  if (slug)
    return content
      .prepare(`select * from ${what} where site = ? and slug = ? and publishedAt <= ?`)
      .bind(site, slug, now)
      .first();
  return (
    await content
      .prepare(`select * from ${what} where site = ? and publishedAt <= ? order by ${order}`)
      .bind(site, now)
      .all()
  ).results;
}

/** Old sitting-versions of entries nobody has touched in a year. Published ones are kept. */
export async function prune() {
  await db()
    .delete(t.versions)
    .where(and(eq(t.versions.published, false), lt(t.versions.createdAt, Date.now() - 365 * 86_400_000)));
}

// ── From Studio's own screens ─────────────────────────────────────────────────────────────────────

async function siteFor(siteId: string) {
  const [site] = await db().select().from(t.sites).where(eq(t.sites.id, siteId));
  if (!site) throw new Problem("That site is gone.");
  return site;
}

/** What a site's page in Studio lists under Content: which kinds the site has, and every entry of each. */
export async function studioContent(siteId: string) {
  const site = await siteFor(siteId);
  const brief = <T extends { id: string; title: string; state: string; updatedAt: number }>(rows: T[]) =>
    rows.map((row) => ({ id: row.id, title: row.title, state: row.state, updatedAt: row.updatedAt }));
  const entries = site.companyId ? await listEntries(site.companyId) : null;
  return {
    hasCompany: !!site.companyId,
    paths: site.content ?? {},
    posts: brief(entries?.posts ?? []),
    albums: brief(entries?.albums ?? []),
    events: brief(entries?.events ?? []),
    sponsors: brief(entries?.sponsors ?? []),
  };
}

/**
 * The address of a site's editor, with this browser marked as you. The editor lives on the client's page, so a company
 * that has no page yet is given its private link here. Nothing is sent to them by that.
 */
export async function studioEditor(siteId: string) {
  const site = await siteFor(siteId);
  if (!site.companyId) throw new Problem("Join this site to a company first. The editor belongs to the company.");
  const [row] = await db()
    .select({ token: t.companies.portalToken })
    .from(t.companies)
    .where(eq(t.companies.id, site.companyId));
  if (!row) throw new Problem("That company is gone.");
  let token = row.token;
  if (!token) {
    token = secretToken();
    await db().update(t.companies).set({ portalToken: token }).where(eq(t.companies.id, site.companyId));
  }
  enterAsStudio(site.companyId);
  return `${APP_URL()}/portal/${token}`;
}
