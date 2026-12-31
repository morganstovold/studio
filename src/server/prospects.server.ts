import { env } from "cloudflare:workers";
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { companies, deals, events, people, prospects } from "../db/schema.ts";
import { type AuditResult, contactsIn, judge, type Page, pagesWorthReading } from "../lib/audit.ts";
import { DAY, titleCase } from "../lib/format.ts";
import { irsReader, irsUrl } from "../lib/irs.ts";
import { FOLLOW_UP_DAYS, footer, MAX_TOUCHES, plainDraft } from "../lib/outreach.ts";
import { ENOUGH, LARGE, photoCandidates, type Pictures, picturesOf, widthOf } from "../lib/photos.ts";
import { hostName } from "../lib/places.ts";
import { assess, BAR, categoryOf, REVENUE_FLOOR } from "../lib/score.ts";
import { registeredIn, registryUrl, signalsOf } from "../lib/signals.ts";
import { townNamed } from "../lib/towns.ts";
import { db, found, log, Problem, profile, readSetting, sitePreview, writeSetting } from "./core.server.ts";
import { isSuppressed, send } from "./gmail.server.ts";
import { tellJarvis } from "./jarvis.server.ts";
import { townsOf } from "./places.server.ts";

type Prospect = typeof prospects.$inferSelect;

export async function getProspect(id: string): Promise<Prospect> {
  const [row] = await db().select().from(prospects).where(eq(prospects.id, id));
  return found(row, "That lead");
}

export async function rescore(id: string) {
  const p = await getProspect(id);
  await db().update(prospects).set(assess(p)).where(eq(prospects.id, id));
}

/** Goes up whenever the way leads are judged changes, so every lead is judged again once. */
const RULES = 7;
/** How far under the bar a graded lead is still worth another visit, for what the new rules look for. */
const NEAR = 10;
export async function rescoreAll(force = false): Promise<void> {
  if (!force && (await readSetting<number>("scoreRules")) === RULES) return;
  const now = new Date();
  const rows = await db().select().from(prospects);
  // What a household earns in each lead's town, for the ones found before that was kept.
  const incomes = new Map<string, number | null>();
  if (!force) {
    for (const state of new Set(rows.map((p) => p.state).filter((st): st is string => !!st))) {
      const towns = await townsOf(state);
      for (const p of rows)
        if (p.state === state && p.city && p.areaIncome === null && !incomes.has(`${p.city}|${state}`))
          incomes.set(`${p.city}|${state}`, townNamed(towns, p.city)?.income ?? null);
    }
  }
  const judged = rows.map((p) => {
    const areaIncome = p.areaIncome ?? incomes.get(`${p.city}|${p.state}`) ?? null;
    return { id: p.id, areaIncome, ...assess({ ...p, areaIncome }, now) };
  });
  for (let at = 0; at < judged.length; at += 500)
    await env.DB.prepare(
      `UPDATE prospects SET score = j.value->>'score', fit = j.value->>'fit', trade = j.value->>'trade', areaIncome = j.value->>'areaIncome'
       FROM json_each(?1) AS j WHERE prospects.id = j.value->>'id'`,
    )
      .bind(JSON.stringify(judged.slice(at, at + 500)))
      .run();
  // Visit the promising ones again for anything the new rules look for.
  if (!force)
    await db()
      .update(prospects)
      .set({ checkedAt: null })
      .where(
        and(
          eq(prospects.status, "new"),
          isNotNull(prospects.audit),
          inArray(prospects.fit, ["good", "weak", "modern"]),
          gte(prospects.score, BAR - NEAR),
        ),
      );
  await writeSetting("scoreRules", RULES);
}

/** Reads the IRS list for one state and keeps the charities of the wanted cities that are big enough to be clients. */
export async function importIrs(state: string, cities: readonly string[]): Promise<{ found: number }> {
  if (!/^[A-Za-z]{2}$/.test(state)) throw new Problem("Use a two-letter state, such as CA.");
  const wanted = new Set(cities.map((c) => c.trim().toUpperCase()).filter(Boolean));
  if (wanted.size === 0) throw new Problem("Add at least one city first.");
  const response = await fetch(irsUrl(state));
  if (!response.ok || !response.body) throw new Problem("The IRS list could not be downloaded. Try again later.");

  // About 200,000 lines for California: read as a stream, and only split the lines that mention a wanted city.
  const reader = response.body.pipeThrough(new TextDecoderStream("windows-1252")).getReader();
  const needles = [...wanted].map((c) => `,${c},`);
  let read: ReturnType<typeof irsReader> | undefined;
  let rest = "";
  let rows: Record<string, unknown>[] = [];
  let total = 0;
  const now = new Date();

  const flush = async () => {
    if (rows.length === 0) return;
    await env.DB.prepare(
      `INSERT INTO prospects (id, workspaceId, ein, name, kind, address, city, state, ntee, revenue, assets, filedThrough, websiteStatus, score, fit, status, touches, createdAt)
       SELECT j.value->>'id', 'main', j.value->>'ein', j.value->>'name', 'charity', j.value->>'address', j.value->>'city', j.value->>'state', j.value->>'ntee',
              j.value->>'revenue', j.value->>'assets', j.value->>'filedThrough', 'unknown', j.value->>'score', j.value->>'fit', 'new', 0, ?2
       FROM json_each(?1) AS j WHERE true
       ON CONFLICT(ein) DO UPDATE SET revenue = excluded.revenue, assets = excluded.assets, filedThrough = excluded.filedThrough, ntee = excluded.ntee, address = excluded.address`,
    )
      .bind(JSON.stringify(rows), Date.now())
      .run();
    total += rows.length;
    rows = [];
  };

  for (;;) {
    const { value, done } = await reader.read();
    const lines = (rest + (value ?? "")).split("\n");
    rest = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!read) {
        read = irsReader(line, wanted);
        continue;
      }
      if (!needles.some((needle) => line.includes(needle))) continue;
      const charity = read(line);
      if (!charity || (charity.revenue ?? 0) < REVENUE_FLOOR) continue;
      const blank = {
        kind: "charity",
        websiteStatus: "unknown",
        email: null,
        phone: null,
        contactName: null,
        introducedBy: null,
        audit: null,
      };
      rows.push({
        ...charity,
        id: crypto.randomUUID(),
        name: titleCase(charity.name),
        address: titleCase(charity.address).replace(
          /, ([A-Z][a-z]) (\d{5})$/,
          (_, st: string, zip: string) => `, ${st.toUpperCase()} ${zip}`,
        ),
        city: titleCase(charity.city),
        ...assess({ ...charity, ...blank }, now),
      });
      if (rows.length >= 400) await flush();
    }
    if (done) break;
  }
  await flush();
  await writeSetting("irs", { state, at: Date.now(), count: total });
  // Leads we already worked on keep their findings, so judge those again with the new figures.
  await rescoreAll(true);
  return { found: total };
}

/** Public web addresses only: no bare numbers, no machine names, nothing that points inward. */
export function publicUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    throw new Problem("That website address does not look right.");
  }
  const host = url.hostname.toLowerCase();
  const inward =
    /(^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(host) ||
    /^[\d.]+$/.test(host) ||
    host.includes(":") ||
    !host.includes(".");
  if (!/^https?:$/.test(url.protocol) || inward || url.username || (url.port && !["80", "443"].includes(url.port))) {
    throw new Problem("That is not a public website address.");
  }
  return url;
}

const AGENT = "Mozilla/5.0 (compatible; SiteCheck/1.0)";

/** Fetches a public address. Every redirect is checked again, so none can lead inward. */
export async function fetchPublic(
  start: URL,
  accept: string,
  most: number,
): Promise<{ url: string; status: number; ms: number; bytes: Uint8Array }> {
  let url = start;
  const began = Date.now();
  const signal = AbortSignal.timeout(12_000);
  for (let hop = 0; hop < 6; hop++) {
    const response = await fetch(url, { redirect: "manual", signal, headers: { "user-agent": AGENT, accept } });
    const next = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && next) {
      await response.body?.cancel();
      url = publicUrl(new URL(next, url).href);
      continue;
    }
    const ms = Date.now() - began;
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    // The size grows on every turn, and the loop also ends when the reader has nothing more.
    // oxlint-disable-next-line no-unmodified-loop-condition
    while (reader && size < most) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader?.cancel().catch(() => undefined);
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    return { url: url.href, status: response.status, ms, bytes };
  }
  return { url: url.href, status: 0, ms: Date.now() - began, bytes: new Uint8Array() };
}

export async function visit(start: URL): Promise<Page> {
  const { bytes, ...page } = await fetchPublic(start, "text/html", 1_500_000);
  return { ...page, html: new TextDecoder().decode(bytes) };
}

/** A front page, trying without https for older sites that only answer there. */
export async function frontPage(website: string): Promise<Page> {
  const url = publicUrl(website);
  let first: Page = { url: url.href, status: 0, ms: 12_000, html: "" };
  try {
    first = await visit(url);
    if (first.status < 500) return first;
  } catch (error) {
    if (error instanceof Problem) throw error;
  }
  const plain = new URL(url.href);
  plain.protocol = "http:";
  return visit(plain).catch(() => first);
}

/** The year a web address was registered, from the public registry. Good to know, never needed. */
async function addressSince(host: string | null): Promise<number | undefined> {
  const url = registryUrl(host);
  if (!url) return undefined;
  try {
    const { status, bytes } = await fetchPublic(new URL(url), "application/rdap+json", 200_000);
    return status === 200 ? registeredIn(JSON.parse(new TextDecoder().decode(bytes))) : undefined;
  } catch {
    return undefined;
  }
}

/** Looks on their contact page when the front page gives no email address. */
async function contactPage(page: Page): Promise<string | undefined> {
  const next = pagesWorthReading(page.html, page.url, 20).find((url) => /contact/i.test(url));
  if (!next) return undefined;
  const contact = await visit(publicUrl(next)).catch(() => undefined);
  return contact?.status === 200 ? contactsIn(contact.html).email : undefined;
}

/**
 * How many large photos the front page has. Most say their size in the page's own code. When that leaves the
 * count short, a few of the ones that say nothing are asked for their first bytes, which hold the size.
 */
async function photosOn(page: Page): Promise<Pictures> {
  const candidates = photoCandidates(page.html, page.url);
  const known = picturesOf(candidates);
  if (known.large >= ENOUGH) return known;
  const silent = candidates.filter((one) => one.width === undefined).slice(0, 8);
  const widths = await Promise.all(
    silent.map(async (one) => {
      try {
        const { status, bytes } = await fetchPublic(publicUrl(one.url), "image/*", 65_536);
        return status === 200 ? widthOf(bytes) : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  return { large: known.large + widths.filter((width) => (width ?? 0) >= LARGE).length, seen: known.seen };
}

/**
 * Opens a lead's website and grades it. `thorough` also counts its large photos and looks up its address's age
 * whatever the score, which otherwise is only done for a lead that could end up worth writing to.
 */
export async function audit(id: string, thorough = false): Promise<void> {
  const p = await getProspect(id);
  if (!p.website) throw new Problem("Add a website address first, or mark that there is none.");
  const keep = (values: Partial<Prospect>) =>
    db()
      .update(prospects)
      .set({ checkedAt: Date.now(), ...values })
      .where(eq(prospects.id, id));
  let page: Page;
  try {
    page = await frontPage(p.website);
  } catch (error) {
    if (error instanceof Problem) await keep({ checkNote: error.message });
    throw error;
  }
  // A refusal is aimed at automated visits. It says nothing about the site, so do not count it against them.
  if ([401, 403, 405, 406, 429, 503].includes(page.status)) {
    const note = "This website blocks automatic checks. Open it yourself to judge it.";
    await keep({ checkNote: note });
    throw new Problem(note);
  }
  const result = judge(page, p.kind, new Date(), p);
  const contacts = contactsIn(page.html);
  let graded: AuditResult = result;
  if (result.loads && !result.parked) {
    const signals = signalsOf(page);
    graded = { ...graded, signals };
    // The two lookups cost a request each, so only for a lead that could end up worth writing to.
    if (thorough || assess({ ...p, audit: graded }).score >= BAR - NEAR) {
      const [since, photos] = await Promise.all([addressSince(p.host), photosOn(page)]);
      graded = { ...graded, photos, signals: { ...signals, ...(since ? { since } : {}) } };
    }
  }
  const lead = {
    ...p,
    audit: graded,
    checkNote: null,
    websiteStatus: "found" as const,
    email: p.email ?? contacts.email ?? null,
    phone: p.phone ?? contacts.phone ?? null,
  };
  if (!lead.email && result.loads && assess(lead).fit === "good") lead.email = (await contactPage(page)) ?? null;
  await keep({
    audit: graded,
    checkNote: null,
    websiteStatus: "found",
    email: lead.email,
    phone: lead.phone,
  });
  await rescore(id);
}

/**
 * Websites still waiting for a grade. Written so the database can go straight to them by status, fit and the
 * missing check (the prospects_waiting index): naming the four fits outright, and only then telling them apart.
 * Asked every two minutes and after every batch, so it must not read every lead.
 */
const waiting = () =>
  and(
    eq(prospects.status, "new"),
    inArray(prospects.fit, ["good", "unsure", "weak", "modern"]),
    isNull(prospects.checkedAt),
    isNotNull(prospects.website),
    // Near misses that were graded before are worth a second look when the rules learn something new.
    or(inArray(prospects.fit, ["good", "unsure"]), isNotNull(prospects.audit)),
  );
export async function waitingForCheck(): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(prospects)
    .where(waiting());
  return row!.n;
}

/** Says, in one note, which of the websites just graded came out as strong leads. */
async function tellOfBest(names: readonly (string | undefined)[]): Promise<void> {
  const best = names.filter((name) => name !== undefined);
  if (!best.length) return;
  await tellJarvis({
    title: best.length === 1 ? "A lead graded best" : `${best.length} leads graded best`,
    detail: `${best.slice(0, 10).join("; ")}${best.length > 10 ? `; and ${best.length - 10} more` : ""}. They are in the lead finder under Strong leads.`,
    urgent: false,
  });
}

/**
 * Grades one website that is still waiting. It never fails: a site that cannot be read is marked instead.
 * Gives the lead's name and town when its website was read and it came out as a strong lead.
 */
async function gradeOne(id: string): Promise<string | undefined> {
  const [still] = await db()
    .select({ id: prospects.id })
    .from(prospects)
    .where(and(eq(prospects.id, id), waiting()));
  if (!still) return undefined;
  const read = await audit(id).then(
    () => true,
    async (error: unknown) => {
      if (error instanceof Problem) return false;
      console.error("website check", error);
      await db()
        .update(prospects)
        .set({ checkedAt: Date.now(), checkNote: "This website could not be read automatically." })
        .where(eq(prospects.id, id));
      return false;
    },
  );
  if (!read) return undefined;
  const [now] = await db()
    .select({ name: prospects.name, city: prospects.city, fit: prospects.fit })
    .from(prospects)
    .where(eq(prospects.id, id));
  return now?.fit === "good" ? `${now.name}${now.city ? ` (${now.city})` : ""}` : undefined;
}

/**
 * Grades the next websites, most promising first, a few at a time. A slow site only holds up its own place
 * in line. A site that fails is marked, so it cannot hold up the rest. `carryOn` can end it early.
 */
export async function checkSome(
  most: number,
  atOnce = 8,
  carryOn: () => Promise<boolean> = async () => true,
): Promise<{ left: number }> {
  const rows = await db()
    .select({ id: prospects.id })
    .from(prospects)
    .where(waiting())
    .orderBy(desc(prospects.score))
    .limit(most);
  let next = 0;
  const best: (string | undefined)[] = [];
  const one = async () => {
    while (next < rows.length && (await carryOn())) {
      const row = rows[next++];
      if (!row) return;
      best.push(await gradeOne(row.id));
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, rows.length) }, one));
  await tellOfBest(best);
  return { left: await waitingForCheck() };
}

/** A grading run the owner started, and the count it began with. */
interface Grading {
  on: boolean;
  start: number;
  /** Goes up each time sites are handed to the queue, so messages from before a pause are dropped. */
  run?: number;
}
/** One website to grade, as the queue carries it. */
export interface GradeMessage {
  id: string;
  run: number;
}
/** The queue that hands websites out for grading. Missing until the app is started with it, and then the schedule does the work. */
const line = () => env.GRADING as Queue<GradeMessage> | undefined;
const GRADING = "grading";
/** When a run last did something, kept apart so pausing and working never overwrite each other. */
const BEAT = "gradingBeat";
const TICK = 120_000;

export async function gradingStatus(): Promise<{ on: boolean; start: number; left: number }> {
  const [g, left] = await Promise.all([readSetting<Grading>(GRADING), waitingForCheck()]);
  return { on: !!g?.on && left > 0, start: left > 0 ? Math.max(g?.start ?? 0, left) : 0, left };
}

/** Starts or pauses grading. Pausing keeps the count it started from, so continuing picks the bar up again. */
export async function setGrading(on: boolean): Promise<void> {
  const [g, left] = await Promise.all([readSetting<Grading>(GRADING), waitingForCheck()]);
  const run = (g?.run ?? 0) + (on ? 1 : 0);
  await writeSetting(
    GRADING,
    left === 0 ? { on: false, start: 0, run } : { on, start: Math.max(g?.start ?? 0, left), run },
  );
  if (on && line()) await writeSetting(BEAT, Date.now());
}

/**
 * Starts or pauses a grading run from somewhere that cannot keep working after it has answered. With the queue,
 * the websites are handed to it now. Without one, the schedule picks the run up within two minutes.
 */
export async function switchGrading(on: boolean): Promise<void> {
  await setGrading(on);
  const g = await readSetting<Grading>(GRADING);
  if (on && g?.on && line()) await fill(g.run ?? 0);
}

/** Hands every waiting website to the queue, most promising first. */
async function fill(run: number): Promise<void> {
  const rows = await db().select({ id: prospects.id }).from(prospects).where(waiting()).orderBy(desc(prospects.score));
  for (let at = 0; at < rows.length; at += 100)
    await line()!.sendBatch(rows.slice(at, at + 100).map(({ id }) => ({ body: { id, run } })));
}

/** Does the work of a run that was just switched on: through the queue, or right here without one. */
export async function gradeNow(): Promise<void> {
  const g = await readSetting<Grading>(GRADING);
  if (!g?.on) return;
  if (line()) await fill(g.run ?? 0);
  else await gradeRun();
}

/** The queue's side: grades the websites it is handed. A site that fails is marked, so nothing is tried forever. */
export async function gradeBatch(batch: MessageBatch<GradeMessage>): Promise<void> {
  const g = await readSetting<Grading>(GRADING);
  const wanted = batch.messages.filter((m) => g?.on && m.body.run === g.run);
  if (wanted.length) await writeSetting(BEAT, Date.now());
  const best = await Promise.all(wanted.map((m) => gradeOne(m.body.id)));
  batch.ackAll();
  await tellOfBest(best);
  if (g?.on && (await waitingForCheck()) === 0) await writeSetting(GRADING, { on: false, start: 0, run: g.run });
}

/** Every two minutes: keeps a run going, and grades the odd new lead when no run is on. */
export async function gradeTick(): Promise<void> {
  if (!line()) {
    if (!(await gradeRun())) await checkSome(5);
    return;
  }
  const g = await readSetting<Grading>(GRADING);
  if (!g?.on) return void (await checkSome(5));
  // Nothing graded for four minutes with sites still waiting: messages were lost, or leads were added. Hand them out again.
  if (Date.now() - ((await readSetting<number>(BEAT)) ?? 0) < 240_000) return;
  const run = (g.run ?? 0) + 1;
  await writeSetting(GRADING, { ...g, run });
  await writeSetting(BEAT, Date.now());
  await fill(run);
}

/**
 * Grades if a run is on, and says whether one is. The schedule calls this every two minutes, so a run carries
 * on with no window open and picks itself up after a restart. Each call works until just before the next one.
 */
export async function gradeRun(): Promise<boolean> {
  const on = async () => !!(await readSetting<Grading>(GRADING))?.on;
  if (!(await on())) return false;
  // The run before this one may be finishing its last sites. One that died stops counting after a minute.
  for (let waited = 0; Date.now() - ((await readSetting<number>(BEAT)) ?? 0) < 60_000; waited += 2000) {
    if (waited >= 40_000) return true;
    await new Promise((done) => setTimeout(done, 2000));
  }
  // Stop taking new sites well before the next call: the local schedule skips a call while this one is still working.
  const until = Math.ceil((Date.now() + 45_000) / TICK) * TICK - 25_000;
  let beat = 0;
  const carryOn = async () => {
    if (Date.now() >= until || !(await on())) return false;
    if (Date.now() - beat > 10_000) await writeSetting(BEAT, (beat = Date.now()));
    return true;
  };
  let left = 1;
  const work = (async () => {
    while (left > 0 && (await carryOn())) left = (await checkSome(60, 10, carryOn)).left;
  })();
  // A site still being read at the end is left for the next run, so this one is over before the next call.
  await Promise.race([work, new Promise((done) => setTimeout(done, until + 15_000 - Date.now()))]);
  if (left === 0) await writeSetting(GRADING, { on: false, start: 0 });
  await writeSetting(BEAT, 0);
  return left > 0 && (await on());
}

/** One website is one lead. Says so when another lead already has it. */
export async function freeHost(website: string, self?: string): Promise<void> {
  const host = hostName(website);
  if (!host) return;
  const [other] = await db()
    .select({ id: prospects.id, name: prospects.name })
    .from(prospects)
    .where(eq(prospects.host, host));
  if (other && other.id !== self) throw new Problem(`${other.name} is already a lead with that website.`);
}

/**
 * Moves a lead into the CRM: a company, and a person when we know a name. From here on the company keeps
 * everything about winning it, and the lead is only what the lead finder found. Safe to repeat.
 */
export async function promote(id: string, actor = "You"): Promise<string> {
  const p = await getProspect(id);
  if (p.companyId) return p.companyId;
  const d = db();
  const companyId = crypto.randomUUID();
  await d.batch([
    d.insert(companies).values({
      id: companyId,
      name: p.name,
      kind: p.kind,
      website: p.website,
      email: p.email,
      phone: p.phone,
      address: p.address,
      city: p.city,
      state: p.state,
      ein: p.ein,
      category: categoryOf(p) ?? null,
      revenue: p.revenue,
      introducedBy: p.introducedBy,
      contactName: p.contactName,
      outreach: "queued",
    }),
    d.insert(events).values({
      companyId,
      kind: "created",
      title: "Added from the lead finder",
      detail: `Score ${p.score} out of 100`,
      actor,
    }),
    d.update(prospects).set({ companyId, status: "company" }).where(eq(prospects.id, id)),
  ]);
  if (p.contactName) await d.insert(people).values({ name: p.contactName, email: p.email, phone: p.phone, companyId });
  return companyId;
}

/**
 * Deleted companies leave their leads behind in the lead finder, set aside. Call it before the delete, while
 * the leads still say which company they became.
 */
export async function releaseLeads(companyIds: readonly string[]): Promise<void> {
  await db()
    .update(prospects)
    .set({ status: "not_now" })
    .where(inArray(prospects.companyId, [...companyIds]));
}

type Company = typeof companies.$inferSelect;

async function getCompany(id: string): Promise<Company> {
  const [row] = await db().select().from(companies).where(eq(companies.id, id));
  return found(row, "That company");
}

/** Sets a company aside, or puts it back to be written to. Either way it goes on the timeline, so the page says why. */
export async function setOutreach(companyId: string, state: "queued" | "not_now", actor = "You"): Promise<void> {
  const c = await getCompany(companyId);
  if (state === "queued" && c.email && (await isSuppressed(c.email)))
    throw new Problem("This address asked not to be contacted, or it bounced.");
  await db()
    .update(companies)
    .set(state === "not_now" ? { outreach: state, nextTouchAt: null } : { outreach: state })
    .where(eq(companies.id, companyId));
  if (state === "not_now")
    await log(companyId, "blocked", "Set aside", "No outreach is due until you put it back.", actor);
  else await log(companyId, "reopened", "Put back in outreach", null, actor);
}

/** Writes the outreach email for a company, fresh from the current settings each time. */
export async function draft(companyId: string): Promise<{ subject: string; body: string }> {
  const c = await getCompany(companyId);
  const me = await profile();
  // The email links to the site built for them, once it has a preview.
  const url = await sitePreview(c.id);
  // What the lead finder learned about their website, when that is where they came from.
  const [lead] = await db()
    .select({ websiteStatus: prospects.websiteStatus })
    .from(prospects)
    .where(eq(prospects.companyId, c.id))
    .limit(1);
  return plainDraft({
    // An email uses the name people call them by, when you have given one.
    name: c.knownAs ?? c.name,
    contactName: c.contactName,
    charity: c.kind === "charity",
    introducedBy: c.introducedBy,
    websiteStatus: lead?.websiteStatus ?? (c.website ? "found" : "none"),
    conceptUrl: url,
    senderName: me.sender,
    about: me.about ?? "",
    touch: c.touches,
  });
}

export async function sentToday(): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(events)
    .where(and(eq(events.kind, "outreach_email"), gt(events.createdAt, Date.now() - DAY)));
  return row?.n ?? 0;
}

async function touched(c: Company, kind: string, title: string, detail: string) {
  const d = db();
  const touches = c.touches + 1;
  await d
    .update(companies)
    .set({
      outreach: "contacted",
      touches,
      lastTouchAt: Date.now(),
      // After the last follow-up, one more wait gives them time to answer before the company is set aside.
      nextTouchAt: Date.now() + FOLLOW_UP_DAYS * DAY,
    })
    .where(eq(companies.id, c.id));
  await d
    .update(deals)
    .set({
      stage: "contacted",
      updatedAt: Date.now(),
      nextStep: touches >= MAX_TOUCHES ? "Wait for a reply" : "Follow up",
      nextStepAt: Date.now() + FOLLOW_UP_DAYS * DAY,
    })
    .where(and(eq(deals.companyId, c.id), inArray(deals.stage, ["lead", "concept", "contacted"])));
  await log(c.id, kind, title, detail);
}

/** One email to one company, sent because the owner pressed Send. */
export async function sendOutreach(companyId: string, subject: string, body: string): Promise<void> {
  const c = await getCompany(companyId);
  const me = await profile();
  if (!c.email) throw new Problem("This company has no email address. Call or visit instead.");
  // A company made by hand, or one that already pays, was never in outreach, so nothing here is due to it.
  if (!c.outreach) throw new Problem("This company is not in outreach. Write to it from Emails instead.");
  if (c.outreach === "replied") throw new Problem("They already replied. Carry on from the inbox.");
  if (c.outreach === "not_now") throw new Problem("This company is set aside. Put it back in outreach first.");
  if (c.touches >= MAX_TOUCHES) throw new Problem("You have written three times. Leave it there.");
  if (!me.address.trim())
    throw new Problem("Add your postal address in Settings. The law requires it on first-contact email.");
  if (await isSuppressed(c.email)) throw new Problem("This address asked not to be contacted, or it bounced.");
  if ((await sentToday()) >= me.dailyLimit)
    throw new Problem(`You have reached your limit of ${me.dailyLimit} outreach emails in 24 hours.`);
  if (/\[[^\]]+\]/.test(`${subject} ${body}`)) throw new Problem("There is still a note in [brackets] to fill in.");
  await send({
    to: c.email,
    subject,
    body: body.trim() + footer(me.address, [me.phone, me.website]),
    fromName: me.sender,
  });
  await touched(
    c,
    "outreach_email",
    `Sent ${c.touches === 0 ? "the first email" : `follow-up ${c.touches}`} to ${c.email}`,
    subject,
  );
}

export async function logTouch(companyId: string, how: "call" | "visit", note: string): Promise<void> {
  await touched(await getCompany(companyId), how, how === "call" ? "Called" : "Visited", note);
}

/** Sets aside companies that never answered. Runs with the mail check. */
export async function retireQuiet(): Promise<void> {
  const d = db();
  const quiet = await d
    .select({ id: companies.id })
    .from(companies)
    .where(
      and(
        eq(companies.outreach, "contacted"),
        sql`${companies.touches} >= ${MAX_TOUCHES}`,
        lte(companies.nextTouchAt, Date.now()),
      ),
    );
  for (const c of quiet) {
    await d.update(companies).set({ outreach: "not_now", nextTouchAt: null }).where(eq(companies.id, c.id));
    await d
      .update(deals)
      .set({ stage: "not_now", nextStep: null, nextStepAt: null })
      .where(and(eq(deals.companyId, c.id), eq(deals.stage, "contacted")));
    await log(c.id, "stage", "Set aside after no reply", null, "Studio");
  }
}
