import { env } from "cloudflare:workers";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { companies, deals, events, people, prospects, prototypes } from "../db/schema.ts";
import { type AuditResult, contactsIn, judge, type Page, pageText } from "../lib/audit.ts";
import { DAY, onlyHere, titleCase } from "../lib/format.ts";
import { irsReader, irsUrl } from "../lib/irs.ts";
import { FOLLOW_UP_DAYS, footer, MAX_TOUCHES, plainDraft } from "../lib/outreach.ts";
import { hostName } from "../lib/places.ts";
import { pagesWorthReading } from "../lib/prototype.ts";
import { assess, categoryOf, datedFrom, REVENUE_FLOOR } from "../lib/score.ts";
import { registeredIn, registryUrl, signalsOf } from "../lib/signals.ts";
import { claudeReady, findWebsite, reviewSite, writeOutreach } from "./claude.server.ts";
import { APP_URL, db, found, log, previewUrl, Problem, profile, readSetting, writeSetting } from "./core.server.ts";
import { isSuppressed, send } from "./gmail.server.ts";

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
const RULES = 5;
export async function rescoreAll(force = false): Promise<void> {
  if (!force && (await readSetting<number>("scoreRules")) === RULES) return;
  const now = new Date();
  // Visit the promising ones again for anything the new rules look for.
  if (!force)
    await db()
      .update(prospects)
      .set({ checkedAt: null })
      .where(and(eq(prospects.status, "new"), isNotNull(prospects.audit), inArray(prospects.fit, ["good", "weak"])));
  const rows = await db().select().from(prospects);
  for (let at = 0; at < rows.length; at += 500)
    await env.DB.prepare(
      `UPDATE prospects SET score = j.value->>'score', fit = j.value->>'fit'
       FROM json_each(?1) AS j WHERE prospects.id = j.value->>'id'`,
    )
      .bind(JSON.stringify(rows.slice(at, at + 500).map((p) => ({ id: p.id, ...assess(p, now) }))))
      .run();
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

/** Opens a lead's website and grades it. Adds Claude's reading of it when asked. */
export async function audit(id: string, withReview: boolean): Promise<void> {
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
  let review: AuditResult["review"] = p.audit?.review;
  if (withReview && result.loads)
    review = (
      await reviewSite({
        name: p.name,
        kind: p.kind,
        category: categoryOf(p),
        url: page.url,
        html: page.html,
        text: pageText(page.html),
        signs: result.dated?.signs ?? [],
      })
    ).value;
  const contacts = contactsIn(page.html);
  let graded: AuditResult = { ...result, ...(review ? { review } : {}) };
  if (result.loads) {
    // Only ask the registry about websites old enough to matter. The rest are set aside whatever it says.
    const since = datedFrom(graded) >= 4 ? await addressSince(p.host) : undefined;
    graded = { ...graded, signals: { ...signalsOf(page), ...(since ? { since } : {}) } };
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

const waiting = () =>
  and(
    isNotNull(prospects.website),
    isNull(prospects.checkedAt),
    eq(prospects.status, "new"),
    // Near misses that were graded before are worth a second look when the rules learn something new.
    or(inArray(prospects.fit, ["good", "unsure"]), and(eq(prospects.fit, "weak"), isNotNull(prospects.audit))),
  );
export async function waitingForCheck(): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(prospects)
    .where(waiting());
  return row!.n;
}

/** Grades one website that is still waiting. It never fails: a site that cannot be read is marked instead. */
async function gradeOne(id: string): Promise<void> {
  const [still] = await db()
    .select({ id: prospects.id })
    .from(prospects)
    .where(and(eq(prospects.id, id), waiting()));
  if (!still) return;
  await audit(id, false).catch(async (error: unknown) => {
    if (error instanceof Problem) return;
    console.error("website check", error);
    await db()
      .update(prospects)
      .set({ checkedAt: Date.now(), checkNote: "This website could not be read automatically." })
      .where(eq(prospects.id, id));
  });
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
  const one = async () => {
    while (next < rows.length && (await carryOn())) {
      const row = rows[next++];
      if (!row) return;
      await gradeOne(row.id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, rows.length) }, one));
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
  await Promise.all(wanted.map((m) => gradeOne(m.body.id)));
  batch.ackAll();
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

/** Asks Claude to look for a lead's website, then checks what it found. */
export async function discover(id: string): Promise<{ note: string }> {
  const p = await getProspect(id);
  const { value } = await findWebsite(p.name, p.city, p.state);
  const website = value.website ? publicUrl(value.website).href : null;
  if (website) await freeHost(website, id);
  await db()
    .update(prospects)
    .set({
      website,
      host: hostName(website) ?? null,
      websiteStatus: website ? "found" : "none",
      audit: null,
      checkedAt: null,
      email: p.email ?? value.email?.toLowerCase() ?? null,
      phone: p.phone ?? value.phone,
    })
    .where(eq(prospects.id, id));
  await rescore(id);
  if (website)
    await audit(id, false).catch((error: unknown) => {
      if (!(error instanceof Problem)) throw error;
    });
  return { note: value.note };
}

/**
 * Moves a lead into the CRM: a company, and a person when we know a name. From here on the company keeps
 * everything about winning it, and the lead is only what the lead finder found. Safe to repeat.
 */
export async function promote(id: string): Promise<string> {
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
export async function setOutreach(companyId: string, state: "queued" | "not_now"): Promise<void> {
  const c = await getCompany(companyId);
  if (state === "queued" && c.email && (await isSuppressed(c.email)))
    throw new Problem("This address asked not to be contacted, or it bounced.");
  await db()
    .update(companies)
    .set(state === "not_now" ? { outreach: state, nextTouchAt: null } : { outreach: state })
    .where(eq(companies.id, companyId));
  if (state === "not_now") await log(companyId, "blocked", "Set aside", "No outreach is due until you put it back.");
  else await log(companyId, "reopened", "Put back in outreach");
}

/** The address to send, once a version has been approved to share. */
async function prototypeUrl(companyId: string): Promise<string | null> {
  // Before Studio is online its links open on this computer only, so never put one in an email.
  if (onlyHere(APP_URL())) return null;
  const [one] = await db()
    .select({ token: prototypes.token, slug: companies.slug })
    .from(prototypes)
    .innerJoin(companies, eq(prototypes.companyId, companies.id))
    .where(
      and(
        eq(prototypes.companyId, companyId),
        isNotNull(prototypes.sharedVersion),
        gt(prototypes.expiresAt, Date.now()),
      ),
    )
    .orderBy(desc(prototypes.createdAt))
    .limit(1);
  return one ? previewUrl(one.slug, one.token) : null;
}

/** Writes the outreach email for a company. */
export async function draft(companyId: string, useClaude: boolean): Promise<{ subject: string; body: string }> {
  const c = await getCompany(companyId);
  const me = await profile();
  const url = await prototypeUrl(c.id);
  // What the lead finder learned about their website, when that is where they came from.
  const [lead] = await db()
    .select({ websiteStatus: prospects.websiteStatus, audit: prospects.audit })
    .from(prospects)
    .where(eq(prospects.companyId, c.id))
    .limit(1);
  const shared = {
    // An email uses the name people call them by, when you have given one.
    name: c.knownAs ?? c.name,
    contactName: c.contactName,
    charity: c.kind === "charity",
    introducedBy: c.introducedBy,
    websiteStatus: lead?.websiteStatus ?? (c.website ? "found" : "none"),
    audit: lead?.audit ?? null,
    conceptUrl: url,
    senderName: me.sender,
    studio: me.studio,
    about: me.about ?? "",
    touch: c.touches,
  };
  const made =
    useClaude && (await claudeReady())
      ? (await writeOutreach({ ...shared, category: c.category ?? undefined, city: c.city, website: c.website })).value
      : plainDraft(shared);
  // Only a draft Claude wrote is kept. The plain one is free, so it is written fresh from the current settings each time.
  const keep = useClaude && (await claudeReady());
  await db()
    .update(companies)
    .set({ draftSubject: keep ? made.subject : null, draftBody: keep ? made.body : null })
    .where(eq(companies.id, c.id));
  return made;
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
      draftSubject: null,
      draftBody: null,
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
    body: body.trim() + footer(me.sender, me.address, [me.phone, me.website]),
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
