import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { eq } from "drizzle-orm";

import type { Doc, Picture, SiteContent } from "../db/schema.ts";

/** Enough of D1 for Drizzle and for the plain statements publishing uses, on top of a real SQLite database. */
function d1(db: Database) {
  const prepare = (query: string, values: unknown[] = []) => {
    const run = () => db.query(query);
    return {
      query,
      values,
      bind: (...next: unknown[]) => prepare(query, next),
      all: async () => ({ results: run().all(...(values as [])), success: true, meta: {} }),
      raw: async () => run().values(...(values as [])),
      first: async () => run().get(...(values as [])),
      run: async () => ({ results: [], success: true, meta: { changes: run().run(...(values as [])).changes } }),
    };
  };
  return { prepare, batch: async (list: ReturnType<typeof prepare>[]) => Promise.all(list.map((s) => s.all())) };
}

/** A database with every migration of a folder applied, as Alchemy applies them. */
function migrated(folder: string) {
  const sqlite = new Database(":memory:");
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .toSorted()) {
    const text = readFileSync(`${folder}/${file}`, "utf8");
    if (text.includes("--> statement-breakpoint")) {
      for (const part of text.split("--> statement-breakpoint")) if (part.trim()) sqlite.run(part);
    } else sqlite.exec(text);
  }
  return sqlite;
}

// Another test file may have put its own `env` in place first, and the server's modules hold whichever came first.
// So the one they hold is the one filled in here.
await mock.module("cloudflare:workers", () => ({ env: { SECRET_KEY: "test", APP_URL: "http://localhost:1440" } }));
const { env } = (await import("cloudflare:workers")) as unknown as { env: Record<string, unknown> };
const core = await import("./core.server.ts");
const content = await import("./content.server.ts");
const t = await import("../db/schema.ts");
type Actor = import("./members.server.ts").Actor;
type Draft = import("./content.server.ts").Draft;

let site: Database;
let who: Actor;

/** The published row as a site's page reads it. */
const onSite = (table: "events" | "sponsors", slug: string) =>
  site.query(`select * from ${table} where site = 'harbor' and slug = ?`).get(slug) as Record<string, unknown> | null;
const said = async () => (await core.db().select().from(t.activity)).map((line) => line.what);

const words = (text: string): Doc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const EMPTY: Doc = { type: "doc", content: [{ type: "paragraph" }] };
const LOGO: Picture = { id: "logo-0001", width: 600, height: 200, alt: "", widths: [480, 600] };

async function setUp(has: SiteContent) {
  const [company] = await core.db().insert(t.companies).values({ name: "Harbor Boosters" }).returning();
  await core
    .db()
    .insert(t.sites)
    .values({ name: "Harbor Boosters", companyId: company!.id, slug: "harbor", content: has });
  who = { company: company!, personId: null, name: "Dana", email: "dana@harbor.example", role: "owner" };
}

beforeEach(async () => {
  const studio = migrated("migrations");
  studio.run("PRAGMA foreign_keys = ON");
  site = migrated("content-migrations");
  env.DB = d1(studio);
  env.CONTENT = d1(site);
  env.SECRET_KEY ??= "test";
  env.APP_URL ??= "http://localhost:1440";
  await setUp({ events: "/events/", sponsors: "/sponsors/" });
});

const event: Draft = {
  title: "Crab Feed",
  summary: "",
  doc: words("Dinner, a raffle and dancing in the gym."),
  cover: null,
  startsOn: "2027-08-27",
  endsOn: null,
  time: "6pm to 8pm",
  place: "The school gym",
  address: "350 East K Street, Benicia",
  link: "https://tickets.example/crab",
  linkLabel: null,
};
async function draftEvent(change: Partial<Draft> = {}) {
  const id = await content.createEntry(who, "event");
  await content.saveEntry(who, "event", id, { ...event, ...change });
  return id;
}

/** The calendar day so many days from now. */
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe("events", () => {
  test("one that is created, saved and published is on the site's database as its page reads it", async () => {
    const id = await draftEvent({ cover: { ...LOGO, id: "photo-0001" } });
    // Until it is published the site has nothing.
    expect(onSite("events", "crab-feed")).toBeNull();
    await content.publishEntry(who, "event", id);
    const row = onSite("events", "crab-feed")!;
    expect(row).toMatchObject({
      site: "harbor",
      slug: "crab-feed",
      title: "Crab Feed",
      summary: "Dinner, a raffle and dancing in the gym.",
      body: "<p>Dinner, a raffle and dancing in the gym.</p>",
      startsOn: "2027-08-27",
      endsOn: null,
      time: "6pm to 8pm",
      place: "The school gym",
      address: "350 East K Street, Benicia",
      link: "https://tickets.example/crab",
      linkLabel: null,
    });
    // A photo nobody described goes out with the event's name as its words.
    expect(JSON.parse(String(row.cover))).toMatchObject({ id: "photo-0001", alt: "Crab Feed" });
    expect(row.publishedAt).toBeGreaterThan(Date.now() - 5000);
    expect(row.updatedAt).toBe(row.publishedAt);
    expect(await content.getEntry(who, "event", id)).toMatchObject({ state: "live", slug: "crab-feed" });
    expect(await said()).toEqual(["edited the event Crab Feed", "published the event Crab Feed"]);
  });

  test("one with nothing written about it publishes an empty body", async () => {
    const id = await draftEvent({ doc: EMPTY });
    await content.publishEntry(who, "event", id);
    expect(onSite("events", "crab-feed")).toMatchObject({ body: "", summary: "" });
  });

  test("its address follows the title until it is first published, then stays", async () => {
    const id = await draftEvent();
    await content.saveEntry(who, "event", id, { ...event, title: "Crab Feed 2027" });
    await content.publishEntry(who, "event", id);
    await content.saveEntry(who, "event", id, { ...event, title: "Crab Feed and Dance" });
    await content.publishEntry(who, "event", id);
    expect(onSite("events", "crab-feed-2027")).toMatchObject({ title: "Crab Feed and Dance" });
    expect(site.query("select count(*) as n from events").get()).toEqual({ n: 1 });
  });

  test("one without a day cannot be published", async () => {
    const id = await draftEvent({ startsOn: null });
    await expect(content.publishEntry(who, "event", id)).rejects.toThrow("Choose the day it is on.");
    // What is not a day is not kept as one.
    await content.saveEntry(who, "event", id, { ...event, startsOn: "2027-02-31" });
    await expect(content.publishEntry(who, "event", id)).rejects.toThrow("Choose the day it is on.");
    expect(onSite("events", "crab-feed")).toBeNull();
  });

  test("one that ends before it starts is refused, and one that ends the same day or later is not", async () => {
    const id = await draftEvent({ endsOn: "2027-08-26" });
    await expect(content.publishEntry(who, "event", id)).rejects.toThrow("ends is before the day it starts");
    await content.saveEntry(who, "event", id, { ...event, endsOn: "2027-08-29" });
    await content.publishEntry(who, "event", id);
    expect(onSite("events", "crab-feed")).toMatchObject({ startsOn: "2027-08-27", endsOn: "2027-08-29" });
  });

  test("a link that is not a web address is refused, and one typed without its start is completed", async () => {
    const id = await draftEvent({ link: "javascript:alert(1)" });
    await expect(content.publishEntry(who, "event", id)).rejects.toThrow("has to be a web address");
    await content.saveEntry(who, "event", id, { ...event, link: "mailto:dana@harbor.example" });
    await expect(content.publishEntry(who, "event", id)).rejects.toThrow("has to be a web address");
    expect(onSite("events", "crab-feed")).toBeNull();
    await content.saveEntry(who, "event", id, { ...event, link: "www.tickets.example/crab", linkLabel: "Get tickets" });
    await content.publishEntry(who, "event", id);
    expect(onSite("events", "crab-feed")).toMatchObject({
      link: "https://www.tickets.example/crab",
      linkLabel: "Get tickets",
    });
  });

  test("one scheduled is written now and shown from its time on", async () => {
    const id = await draftEvent();
    const at = Date.now() + 3 * 86_400_000;
    await expect(content.publishEntry(who, "event", id, Date.now() - 1000)).rejects.toThrow("still to come");
    await content.publishEntry(who, "event", id, at);
    expect(onSite("events", "crab-feed")).toMatchObject({ publishedAt: at });
    // A site that asks Studio for its rows does not get it yet.
    expect(await content.publishedRows("harbor", "events")).toEqual([]);
    expect(await content.publishedRows("harbor", "events", "crab-feed")).toBeNull();
    const entry = await content.getEntry(who, "event", id);
    expect(entry).toMatchObject({ state: "scheduled", scheduledFor: at, address: null });
    expect((await said()).at(-1)).toStartWith("scheduled the event Crab Feed for ");
    // Published now, it is there at once.
    await content.publishEntry(who, "event", id);
    expect(await content.publishedRows("harbor", "events")).toHaveLength(1);
  });

  test("taking one off the site removes its row and keeps the draft", async () => {
    const id = await draftEvent();
    await content.publishEntry(who, "event", id);
    await content.unpublishEntry(who, "event", id);
    expect(onSite("events", "crab-feed")).toBeNull();
    expect(await content.getEntry(who, "event", id)).toMatchObject({ state: "draft", title: "Crab Feed" });
    expect((await said()).at(-1)).toBe("took the event Crab Feed off the site");
    // Deleting a published one removes it from the site too.
    await content.publishEntry(who, "event", id);
    await content.removeEntry(who, "event", id);
    expect(onSite("events", "crab-feed")).toBeNull();
    await expect(content.getEntry(who, "event", id)).rejects.toThrow("That event no longer exists.");
  });

  test("the list has what is coming first, soonest at the top, then what is over, newest first", async () => {
    for (const [title, startsOn, endsOn] of [
      ["Last year", day(-365), null],
      ["Next month", day(30), null],
      ["Last week", day(-7), null],
      ["Next week", day(7), null],
      // Started a while ago and still running, so it is not over.
      ["Running now", day(-3), day(3)],
    ] as const)
      await draftEvent({ title, startsOn, endsOn });
    const { events } = await content.listEntries(who.company.id);
    expect(events.map((e) => e.title)).toEqual(["Running now", "Next week", "Next month", "Last week", "Last year"]);
    expect(events.map((e) => e.past)).toEqual([false, false, false, true, true]);
  });

  test("a site that asks Studio for its rows gets events by day, and a draft can be previewed", async () => {
    await content.publishEntry(who, "event", await draftEvent({ title: "Later", startsOn: "2027-10-01" }));
    await content.publishEntry(who, "event", await draftEvent({ title: "Sooner", startsOn: "2027-09-01" }));
    const rows = (await content.publishedRows("harbor", "events")) as { title: string }[];
    expect(rows.map((row) => row.title)).toEqual(["Sooner", "Later"]);
    const draft = await draftEvent({ title: "Not yet out", startsOn: null, doc: EMPTY });
    const found = await content.draftRow(await content.draftToken("event", draft));
    expect(found).toMatchObject({ kind: "event", row: { slug: "not-yet-out", title: "Not yet out", body: "" } });
    // The page expects a day even of a draft that has none yet.
    expect(found!.row.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await content.draftRow(`${await content.draftToken("event", draft)}x`)).toBeNull();
  });

  test("an earlier version brings its day and place back", async () => {
    const id = await draftEvent();
    await content.publishEntry(who, "event", id);
    await content.saveEntry(who, "event", id, { ...event, startsOn: "2027-09-03", place: "The park" });
    const versions = await content.listVersions(who, "event", id);
    await content.restoreVersion(who, "event", id, versions.find((v) => v.published)!.id);
    expect(await content.getEntry(who, "event", id)).toMatchObject({
      startsOn: "2027-08-27",
      place: "The school gym",
      state: "changed",
    });
  });

  test("a site without an events page refuses to make one", async () => {
    await core
      .db()
      .update(t.sites)
      .set({ content: { sponsors: "/sponsors/" } })
      .where(eq(t.sites.slug, "harbor"));
    await expect(content.createEntry(who, "event")).rejects.toThrow("This site has no events page yet.");
    // What it does have still works.
    expect(await content.createEntry(who, "sponsor")).toBeString();
    await core
      .db()
      .update(t.sites)
      .set({ content: { events: "/events/" } })
      .where(eq(t.sites.slug, "harbor"));
    await expect(content.createEntry(who, "sponsor")).rejects.toThrow("This site has no sponsors page yet.");
  });
});

const sponsor: Draft = {
  title: "Acme Hardware",
  summary: "",
  doc: EMPTY,
  cover: LOGO,
  link: "acme.example",
  tier: "Gold",
};
async function draftSponsor(change: Partial<Draft> = {}) {
  const id = await content.createEntry(who, "sponsor");
  await content.saveEntry(who, "sponsor", id, { ...sponsor, ...change });
  return id;
}

describe("sponsors", () => {
  test("one that is published is on the site's database with its logo, link, group and note", async () => {
    const id = await draftSponsor({ note: "Thank you for the lumber" });
    await content.publishEntry(who, "sponsor", id);
    const row = onSite("sponsors", "acme-hardware")!;
    expect(row).toMatchObject({
      site: "harbor",
      title: "Acme Hardware",
      link: "https://acme.example",
      tier: "Gold",
      note: "Thank you for the lumber",
      position: 1,
    });
    // The logo is read out as the sponsor's name.
    expect(JSON.parse(String(row.logo))).toEqual({ ...LOGO, alt: "Acme Hardware" });
    expect(await said()).toEqual(["edited the sponsor Acme Hardware", "added the sponsor Acme Hardware"]);
    // Its address is the page they are all listed on, and there is no draft of it to preview.
    await core.db().update(t.sites).set({ status: "live", domain: "harbor.example" }).where(eq(t.sites.slug, "harbor"));
    expect(await content.getEntry(who, "sponsor", id)).toMatchObject({
      state: "live",
      address: "https://www.harbor.example/sponsors/",
      preview: null,
    });
    expect(await content.draftRow(await content.draftToken("sponsor" as never, id))).toBeNull();
  });

  test("one needs a name, a real link if it has one, and cannot be set for later", async () => {
    const id = await draftSponsor({ title: " ", link: "" });
    await expect(content.publishEntry(who, "sponsor", id)).rejects.toThrow("Give the sponsor a name.");
    // A name can be two letters.
    await content.saveEntry(who, "sponsor", id, { ...sponsor, title: "3M", link: "ftp://files.example" });
    await expect(content.publishEntry(who, "sponsor", id)).rejects.toThrow("has to be a web address");
    await content.saveEntry(who, "sponsor", id, { ...sponsor, title: "3M", link: "", cover: null });
    await expect(content.publishEntry(who, "sponsor", id, Date.now() + 86_400_000)).rejects.toThrow("at once");
    await content.publishEntry(who, "sponsor", id);
    expect(onSite("sponsors", "3m")).toMatchObject({ title: "3M", link: null, logo: null });
  });

  test("a new one goes last, and a new order is written through to the ones on the site", async () => {
    const a = await draftSponsor({ title: "Acme" });
    const b = await draftSponsor({ title: "Bayside" });
    const c = await draftSponsor({ title: "Carquinez" });
    await content.publishEntry(who, "sponsor", a);
    await content.publishEntry(who, "sponsor", c);
    const listed = async () => (await content.listEntries(who.company.id)).sponsors.map((s) => s.title);
    expect(await listed()).toEqual(["Acme", "Bayside", "Carquinez"]);
    await content.orderSponsors(who, [c, b, a]);
    expect(await listed()).toEqual(["Carquinez", "Bayside", "Acme"]);
    expect(onSite("sponsors", "carquinez")).toMatchObject({ position: 1 });
    expect(onSite("sponsors", "acme")).toMatchObject({ position: 3 });
    // The draft moved here and is not on the site.
    expect(onSite("sponsors", "bayside")).toBeNull();
    const rows = (await content.publishedRows("harbor", "sponsors")) as { title: string }[];
    expect(rows.map((row) => row.title)).toEqual(["Carquinez", "Acme"]);
    // One added afterwards is last, and takes that place to the site.
    const d = await draftSponsor({ title: "Delta" });
    await content.publishEntry(who, "sponsor", d);
    expect(onSite("sponsors", "delta")).toMatchObject({ position: 4 });
    expect((await said()).filter((line) => line.includes("order"))).toEqual(["changed the order of the sponsors"]);
  });

  test("taking one off the site removes its row and keeps it here", async () => {
    const id = await draftSponsor();
    await content.publishEntry(who, "sponsor", id);
    await content.unpublishEntry(who, "sponsor", id);
    expect(onSite("sponsors", "acme-hardware")).toBeNull();
    expect((await content.listEntries(who.company.id)).sponsors).toMatchObject([
      { title: "Acme Hardware", state: "draft" },
    ]);
    expect((await said()).at(-1)).toBe("took the sponsor Acme Hardware off the site");
  });
});

// ── Bringing in an old site's events and sponsors, as its content.json writes them ───────────────────────────────

type OldEntry = import("../lib/bring.ts").OldEntry;
const bring = await import("../lib/bring.ts");

const OLD_EVENT: OldEntry = {
  slug: "golf-classic",
  title: "First Inaugural Golf Classic",
  summary: "A four-person scramble with proceeds funding scholarships.",
  body: '<p><strong>A day of golf &amp; giving.</strong></p><h2>More than a tournament.</h2><p>Every player becomes part of something bigger.</p><dl class="facts"><div><dt>Format</dt><dd>Four Person Scramble</dd></div></dl><figure><img src="/media/photo-tee/480.webp" srcset="/media/photo-tee/480.webp 480w, /media/photo-tee/960.webp 960w" width="960" height="640" alt="The first tee"></figure><p class="action"><a class="button" href="/contact/">Sponsorship Inquiries</a></p>',
  cover: { id: "photo-golf-course", width: 2000, height: 1333, alt: "Golf course", widths: [480, 2000] },
  startsOn: "2026-05-28",
  endsOn: null,
  time: null,
  place: "Eagle Vines Vineyards & Golf Club",
  address: "580 S Kelly Rd, American Canyon, CA 94503",
  link: "https://forms.example/golf",
  linkLabel: "Get Notified",
  // Whole seconds, as that site's file writes its dates.
  publishedAt: 1763208000,
};
const OLD_SPONSORS: OldEntry[] = [
  {
    slug: "alogistico",
    title: "Alogistico",
    logo: { id: "logo-alogistico", width: 480, height: 62, alt: "Alogistico", widths: [120, 240, 480] },
    link: null,
    tier: "Business",
    note: null,
    position: 0,
    publishedAt: 1780000000,
  },
  {
    slug: "3m",
    title: "3M",
    logo: null,
    link: "https://3m.example",
    tier: "Business",
    note: null,
    position: 1,
    publishedAt: 1780000000,
  },
  {
    slug: "the-baldwin-family",
    title: "The Baldwin Family",
    logo: null,
    link: null,
    tier: "Family",
    note: "Founding family",
    position: 2,
    publishedAt: 1780000000,
  },
];
const OLD_FILE = { posts: [], albums: [], events: [OLD_EVENT], sponsors: OLD_SPONSORS };

describe("bringing in an old site's events and sponsors", () => {
  /** What the media bucket holds, by its key, and every address a picture was asked for at. */
  let bucket: Map<string, Uint8Array>;
  let asked: string[];
  const real = globalThis.fetch;
  /** The bytes the old site serves for one file: not a real picture, and never read as one. */
  const served = (address: string) => new TextEncoder().encode(`RIFF WEBP VP8L with alpha ${address}`);

  beforeEach(() => {
    who = { ...who, name: "Morgan", role: "studio" };
    bucket = new Map();
    asked = [];
    env.MEDIA = { put: async (key: string, bytes: ArrayBuffer) => void bucket.set(key, new Uint8Array(bytes)) };
    env.SITE_PREVIEW_ORIGIN = "https://old.example";
    globalThis.fetch = (async (address: string) => {
      asked.push(address);
      return new Response(served(address), { headers: { "content-type": "image/webp" } });
    }) as unknown as typeof fetch;
  });
  // Nothing else in this file asks the network for anything; the next file gets the real one back.
  const done = () => void (globalThis.fetch = real);

  /** The whole run as the page does it: every picture, then every entry, one at a time. */
  async function run(file = OLD_FILE, has?: SiteContent) {
    const site = (await content.contentSite(who.company.id))!;
    const plan = bring.bringPlan(file, has ?? site.content);
    const kept: Record<string, Picture> = {};
    for (const picture of plan.pictures.values()) kept[picture.id] = await content.bringPicture(who, picture);
    const answers = [];
    for (const { kind, entry } of plan.entries)
      answers.push({ kind, slug: entry.slug, ...(await content.bringEntry(who, kind, entry, kept)) });
    return { plan, kept, answers };
  }

  test("an event lands published with its address, days, place, link, pictures and first date", async () => {
    const { kept } = await run();
    done();
    const row = onSite("events", "golf-classic")!;
    expect(row).toMatchObject({
      site: "harbor",
      slug: "golf-classic",
      title: "First Inaugural Golf Classic",
      summary: "A four-person scramble with proceeds funding scholarships.",
      startsOn: "2026-05-28",
      endsOn: null,
      time: null,
      place: "Eagle Vines Vineyards & Golf Club",
      address: "580 S Kelly Rd, American Canyon, CA 94503",
      link: "https://forms.example/golf",
      linkLabel: "Get Notified",
      // The file's seconds, as the thousandths Studio keeps.
      publishedAt: 1763208000_000,
    });
    const cover = kept["photo-golf-course"]!;
    expect(JSON.parse(String(row.cover))).toEqual({ ...cover, alt: "Golf course" });
    // The body comes back out in the shapes the site's event page reads its parts from.
    const tee = kept["photo-tee"]!;
    expect(String(row.body).split("\n")).toEqual([
      "<p><strong>A day of golf &amp; giving.</strong></p>",
      "<h2>More than a tournament.</h2>",
      "<p>Every player becomes part of something bigger.</p>",
      '<dl class="facts"><div><dt>Format</dt><dd>Four Person Scramble</dd></div></dl>',
      expect.stringContaining(`<figure><img src="/media/${tee.id}/960.webp"`),
      '<p class="action"><a class="button" href="/contact/">Sponsorship Inquiries</a></p>',
    ]);
    expect(row.body).toContain('alt="The first tee"');
    // And it is an event like one written here: editable, on the site, dated as it was.
    const [here] = await core.db().select().from(t.siteEvents);
    expect(here).toMatchObject({ slug: "golf-classic", publishedAt: 1763208000_000, createdAt: 1763208000_000 });
    expect(await content.getEntry(who, "event", here!.id)).toMatchObject({ state: "live" });
    expect(here!.doc.content!.map((node) => node.type)).toEqual([
      "paragraph",
      "heading",
      "paragraph",
      "facts",
      "picture",
      "action",
    ]);
  });

  test("sponsors land published in the file's order with their places, groups, notes and logos", async () => {
    const { kept } = await run();
    done();
    const rows = (await content.publishedRows("harbor", "sponsors")) as Record<string, unknown>[];
    expect(rows.map((row) => [row.slug, row.position])).toEqual([
      ["alogistico", 0],
      ["3m", 1],
      ["the-baldwin-family", 2],
    ]);
    expect(rows[0]).toMatchObject({ title: "Alogistico", link: null, tier: "Business", note: null });
    expect(rows[1]).toMatchObject({ title: "3M", link: "https://3m.example", logo: null });
    expect(rows[2]).toMatchObject({ tier: "Family", note: "Founding family", publishedAt: 1780000000_000 });
    const logo = kept["logo-alogistico"]!;
    expect(JSON.parse(String(rows[0]!.logo))).toEqual({
      id: logo.id,
      width: 480,
      height: 62,
      alt: "Alogistico",
      widths: [120, 240, 480],
    });
    expect((await content.listEntries(who.company.id)).sponsors.map((s) => [s.title, s.state])).toEqual([
      ["Alogistico", "live"],
      ["3M", "live"],
      ["The Baldwin Family", "live"],
    ]);
  });

  test("a picture is read from the site's own address in every size and kept byte for byte", async () => {
    const { kept } = await run();
    done();
    const logo = kept["logo-alogistico"]!;
    expect(asked.filter((address) => address.includes("logo-alogistico"))).toEqual([
      "https://old.example/media/logo-alogistico/120.webp",
      "https://old.example/media/logo-alogistico/240.webp",
      "https://old.example/media/logo-alogistico/480.webp",
    ]);
    // Nothing is made again from it, so a logo keeps its whole shape and its see-through background.
    for (const width of [120, 240, 480])
      expect(bucket.get(`harbor/${logo.id}/${width}.webp`)).toEqual(
        served(`https://old.example/media/logo-alogistico/${width}.webp`),
      );
    // One request for each size of the four pictures: a cover, a picture in a body, and a logo.
    expect(asked).toHaveLength(2 + 2 + 3);
  });

  test("run again, it brings nothing twice and copies no picture twice", async () => {
    const first = await run();
    const files = asked.length;
    const second = await run();
    done();
    expect(first.answers.map((one) => one.brought)).toEqual([true, true, true, true]);
    expect(second.answers.map((one) => one.brought)).toEqual([false, false, false, false]);
    expect(second.answers.map((one) => one.id)).toEqual(first.answers.map((one) => one.id));
    expect(second.kept).toEqual(first.kept);
    expect(asked).toHaveLength(files);
    expect(site.query("select count(*) as n from events").get()).toEqual({ n: 1 });
    expect(site.query("select count(*) as n from sponsors").get()).toEqual({ n: 3 });
    expect(await core.db().select().from(t.siteEvents)).toHaveLength(1);
    expect(await core.db().select().from(t.sponsors)).toHaveLength(3);
    expect(await core.db().select().from(t.media)).toHaveLength(3);
    // One changed here since is left as it is.
    const [alogistico] = first.answers.filter((one) => one.slug === "alogistico");
    await content.saveEntry(who, "sponsor", alogistico!.id, { ...sponsor, title: "Alogistico Inc", cover: null });
    await content.publishEntry(who, "sponsor", alogistico!.id);
    await run();
    expect(onSite("sponsors", "alogistico")).toMatchObject({ title: "Alogistico Inc", position: 0 });
  });

  test("a site without events switched on has the file's events skipped, and its sponsors still brought", async () => {
    await core
      .db()
      .update(t.sites)
      .set({ content: { sponsors: "/sponsors/" } })
      .where(eq(t.sites.slug, "harbor"));
    const { plan, answers } = await run();
    expect(plan.skipped).toEqual([{ kind: "event", count: 1 }]);
    expect(answers.map((one) => one.kind)).toEqual(["sponsor", "sponsor", "sponsor"]);
    // No picture of a skipped event is copied either.
    expect(asked.every((address) => address.includes("logo-alogistico"))).toBe(true);
    expect(site.query("select count(*) as n from events").get()).toEqual({ n: 0 });
    expect(site.query("select count(*) as n from sponsors").get()).toEqual({ n: 3 });
    // Asked for one all the same, Studio says what to do first.
    await expect(content.bringEntry(who, "event", OLD_EVENT, {})).rejects.toThrow(
      "This site has no events page switched on. Switch it on in the site's settings first.",
    );
    done();
    expect(await core.db().select().from(t.siteEvents)).toHaveLength(0);
  });

  test("one that cannot be brought is refused by itself, and only Studio's own person may bring any", async () => {
    // Its logo was not copied: brought without it, it would never get it.
    await expect(content.bringEntry(who, "sponsor", OLD_SPONSORS[0]!, {})).rejects.toThrow(
      "Alogistico: its logo logo-alogistico was not copied first.",
    );
    await expect(content.bringEntry(who, "event", { ...OLD_EVENT, cover: null, startsOn: null }, {})).rejects.toThrow(
      "Choose the day it is on.",
    );
    await expect(content.bringEntry(who, "sponsor", { ...OLD_SPONSORS[1]!, slug: "Not A Slug" }, {})).rejects.toThrow(
      "not written as this page expects",
    );
    // The others are not held up by it.
    expect((await content.bringEntry(who, "sponsor", OLD_SPONSORS[1]!, {})).brought).toBe(true);
    await expect(content.bringEntry({ ...who, role: "owner" }, "sponsor", OLD_SPONSORS[2]!, {})).rejects.toThrow(
      "Only Studio can bring in a site's old content.",
    );
    done();
    expect(site.query("select slug from sponsors").all()).toEqual([{ slug: "3m" }]);
    expect(site.query("select count(*) as n from events").get()).toEqual({ n: 0 });
  });
});
