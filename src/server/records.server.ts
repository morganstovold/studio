/**
 * What Studio's screens read and change, as plain functions. The screens call them through fns.ts, behind the
 * owner's sign-in; the assistant's address (mcp.server.ts) calls the very same ones behind its key. So both see the
 * same records and every change writes the same line on a company's timeline, whoever made it.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, lt, lte, ne, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { DAY } from "../lib/format.ts";
import { slugOf } from "../lib/outreach.ts";
import { OPEN_STAGES, optionOf, PLANS, slugProblem, STAGES } from "../lib/plans.ts";
import { stageOf } from "../lib/portal.ts";
import { PAGE_PATH } from "../lib/slugs.ts";
import * as ads from "./ads.server.ts";
import { APP_URL, db, found, log, Problem, profile, readSetting, SITE_URL } from "./core.server.ts";
import * as deals from "./deals.server.ts";
import * as gmail from "./gmail.server.ts";
import * as intake from "./intake.server.ts";
import { canDeploy, DEPLOY_WAIT, incidentHistory } from "./sites.server.ts";
import { stripeReady } from "./stripe.server.ts";
import { payingNow } from "./terms.server.ts";

// ── Records: companies, people, deals, tasks, notes, sites, change requests ──────────────────────

export const short = z.string().trim().max(500);
export const optional = short.nullable().transform((v) => v || null);
export const cents = z.number().int().min(0).max(100_000_00);
const time = z.number().int().nullable();

/** What may be written to each table. Anything not listed here cannot be changed from the browser. */
const pagePath = z.string().regex(PAGE_PATH, "A page path looks like /news/");
const FIELDS = {
  companies: z.object({
    name: short.min(1),
    knownAs: optional,
    kind: z.enum(["charity", "business"]),
    status: z.enum(["lead", "client", "past"]),
    website: optional,
    phone: optional,
    email: optional,
    address: optional,
    city: optional,
    state: optional,
    category: optional,
    revenue: z.number().int().nullable(),
    description: z.string().max(5000).nullable(),
    introducedBy: optional,
    contactName: optional,
  }),
  people: z.object({
    name: short.min(1),
    email: optional,
    phone: optional,
    title: optional,
    companyId: optional,
    /** Their place on the company's client page: owner, editor, or none. */
    portalRole: z.enum(["owner", "editor"]).nullable(),
  }),
  deals: z.object({
    name: short.min(1),
    companyId: optional,
    stage: z.enum(STAGES.map((s) => s.value) as [string, ...string[]]),
    monthly: cents,
    setup: cents,
    nextStep: optional,
    nextStepAt: time,
    position: z.number(),
  }),
  tasks: z.object({ title: short.min(1), companyId: optional, dueAt: time, doneAt: time }),
  notes: z.object({ title: short, body: z.string().max(50_000), companyId: z.string() }),
  sites: z.object({
    name: short.min(1),
    companyId: optional,
    status: z.enum(["planning", "building", "review", "live", "paused"]),
    slug: optional,
    domain: optional,
    repo: optional,
    byHand: z.boolean(),
    brief: z.string().max(50_000).nullable(),
    notifyEmail: optional,
    /** The page its posts, albums, events and sponsors are each listed on, such as "/news/". Empty for a site with none. */
    content: z
      .object({
        posts: pagePath.optional(),
        albums: pagePath.optional(),
        events: pagePath.optional(),
        sponsors: pagePath.optional(),
      })
      .nullable(),
  }),
  photographers: z.object({
    name: short.min(1),
    email: optional,
    phone: optional,
    area: optional,
    portfolio: optional,
    standing: z.enum(["trying", "trusted", "stopped"]),
    payBy: z.enum(["cash", "venmo", "zelle", "paypal", "check", "card", "bank", "other"]).nullable(),
    payTo: optional,
    rates: z.string().trim().max(2000).nullable(),
    agreedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    w9On: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    notes: z.string().max(10_000).nullable(),
  }),
  changeRequests: z.object({
    title: short.min(1),
    detail: z.string().max(20_000),
    companyId: z.string(),
    size: z.enum(["small", "quoted"]),
    status: z.enum(["new", "working", "done"]),
    source: short,
    threadId: optional,
    doneAt: time,
  }),
} as const;
export type Table = keyof typeof FIELDS;
export const TABLES = {
  companies: t.companies,
  people: t.people,
  deals: t.deals,
  tasks: t.tasks,
  notes: t.notes,
  sites: t.sites,
  changeRequests: t.changeRequests,
  photographers: t.photographers,
};
export const tableName = z.enum(Object.keys(FIELDS) as [Table, ...Table[]]);
const STAMPED = new Set<Table>(["companies", "people", "deals", "notes", "sites", "photographers"]);

const NICE: Record<string, string> = {
  companyId: "company",
  nextStep: "next step",
  nextStepAt: "next step date",
  introducedBy: "introduced by",
  knownAs: "known as",
  contactName: "who to write to",
  notifyEmail: "form email",
  byHand: "working by hand",
};

async function check(table: Table, values: Record<string, unknown>, self?: string) {
  if (table === "sites" && typeof values.slug === "string") {
    const wrong = slugProblem(values.slug);
    if (wrong) throw new Problem(wrong);
    const [taken] = await db().select({ id: t.sites.id }).from(t.sites).where(eq(t.sites.slug, values.slug));
    if (taken && taken.id !== self) throw new Problem("Another site already uses that address.");
  }
  if (table === "sites" && typeof values.repo === "string" && !/^[\w.-]+\/[\w.-]+$/.test(values.repo))
    throw new Problem("Write the repository as owner/name.");
  if (
    (table === "people" || table === "companies" || table === "photographers") &&
    typeof values.email === "string" &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)
  ) {
    throw new Problem("That email address does not look right.");
  }
}

/** Adds one record, and says so on its company's timeline. `actor` is who did it, as the timeline names them. */
export async function createRecord(table: Table, given: Record<string, unknown>, actor = "You") {
  const values = FIELDS[table].partial().parse(given) as Record<string, unknown>;
  await check(table, values);
  const newId = crypto.randomUUID();
  const extra =
    table === "deals"
      ? { position: Date.now(), monthly: PLANS.managed.monthly, setup: PLANS.managed.setup }
      : // A lead added by hand has not been written to yet, so its first email is due like any other lead's.
        table === "companies" && (values.status ?? "lead") === "lead"
        ? { outreach: "queued" }
        : {};
  await db()
    .insert(TABLES[table])
    .values({ ...extra, ...values, id: newId } as never);
  const companyId = table === "companies" ? newId : (values.companyId as string | undefined);
  const title: Record<Table, string> = {
    companies: "Company created",
    people: `Added ${values.name}`,
    deals: `Deal created: ${values.name}`,
    tasks: `Task added: ${values.title}`,
    notes: "Note added",
    sites: `Site created: ${values.name}`,
    changeRequests: `Change requested: ${values.title}`,
    photographers: `Photographer added: ${values.name}`,
  };
  if (companyId)
    await log(
      companyId,
      table === "notes" ? "note" : table === "tasks" ? "task" : table === "changeRequests" ? "change" : "created",
      title[table],
      table === "notes" ? String(values.title || "") : null,
      actor,
    );
  return { id: newId };
}

/** Changes one record, and says what changed on its company's timeline. */
export async function updateRecord(table: Table, id: string, given: Record<string, unknown>, actor = "You") {
  const values = FIELDS[table].partial().parse(given) as Record<string, unknown>;
  if (Object.keys(values).length === 0) return;
  await check(table, values, id);
  const rows = TABLES[table] as typeof t.companies;
  const [before] = (await db().select().from(rows).where(eq(rows.id, id))) as Record<string, unknown>[];
  found(before);
  if (table === "changeRequests" && values.status) values.doneAt = values.status === "done" ? Date.now() : null;
  await db()
    .update(rows)
    .set({ ...values, ...(STAMPED.has(table) ? { updatedAt: Date.now() } : {}) } as never)
    .where(eq(rows.id, id));

  const companyId = table === "companies" ? id : ((before!.companyId as string | null) ?? null);
  if (!companyId) return;
  if (table === "companies" && "knownAs" in values && values.knownAs !== before!.knownAs)
    await renameAddress(companyId);
  if (table === "deals" && values.stage && values.stage !== before!.stage) {
    await log(
      companyId,
      "stage",
      `Moved to ${optionOf(STAGES, values.stage as string).label}`,
      `From ${optionOf(STAGES, before!.stage as string).label}`,
      actor,
    );
  } else if (table === "tasks" && values.doneAt && !before!.doneAt) {
    await log(companyId, "task", `Finished: ${before!.title}`, null, actor);
  } else if (table === "changeRequests" && values.status === "done" && before!.status !== "done") {
    await log(companyId, "change", `Change done: ${before!.title}`, null, actor);
  } else if (table === "companies" || table === "sites") {
    const changed = Object.keys(values).filter(
      // A site's blog and gallery pages are settings, not something that happened to the company.
      (k) => values[k] !== before![k] && k !== "description" && k !== "brief" && k !== "content",
    );
    if (changed.length)
      await log(
        companyId,
        "edit",
        `Changed ${changed.map((k) => NICE[k] ?? k).join(", ")}`,
        changed.length !== 1
          ? null
          : typeof values[changed[0]!] === "boolean"
            ? values[changed[0]!]
              ? "Switched on"
              : "Switched off"
            : String(values[changed[0]!] ?? "Cleared"),
        actor,
      );
  }
}

// ── What lists share ─────────────────────────────────────────────────────────────────────────────

export const companyCols = { companyName: t.companies.name };

/** Whether a site is being deployed right now, and whether its latest deploy failed. */
export const deployState = {
  building: sql<number>`(select count(*) from site_deploys d where d.siteId = ${t.sites.id} and d.status in ('queued','running') and d.startedAt > (unixepoch() * 1000 - ${DEPLOY_WAIT}))`,
  lastFailed: sql<number>`coalesce((select d.status = 'failed' from site_deploys d where d.siteId = ${t.sites.id} order by d.startedAt desc limit 1), 0)`,
};

/** Every open deal needs a next step and a date. These have none, the date has gone by, or nothing moved in two weeks. */
export const needsNextStep = (now = Date.now()): SQL =>
  and(
    inArray(t.deals.stage, OPEN_STAGES),
    or(isNull(t.deals.nextStepAt), lt(t.deals.nextStepAt, now), lt(t.deals.updatedAt, now - 14 * DAY)),
  )!;

/**
 * Companies with a first email to send, and ones with no reply after the wait: a reminder to call, visit or write
 * again.
 */
export function outreachDue(): SQL {
  return or(
    eq(t.companies.outreach, "queued"),
    and(eq(t.companies.outreach, "contacted"), lt(t.companies.touches, 3), lte(t.companies.nextTouchAt, Date.now())),
  )!;
}

// ── Lead finder ──────────────────────────────────────────────────────────────────────────────────

export const leadFilters = z.object({
  text: z.string().max(100).default(""),
  cities: z.array(z.string()).default([]),
  /** IRS letters for charities, names for businesses. */
  categories: z.array(z.string().max(40)).default([]),
  minRevenue: z.number().nullable().default(null),
  maxRevenue: z.number().nullable().default(null),
  website: z.enum(["any", "dated", "none", "unknown"]).default("any"),
  /** best = worth a look: graded well, or not graded yet. */
  fit: z
    .enum(["best", "weak", "unsure", "modern", "none", "small", "large", "gone", "quiet", "doubt", "any"])
    .default("best"),
  /** Lines of work, by their keys in lib/trades.ts. */
  trades: z.array(z.string().max(40)).default([]),
  kind: z.enum(["any", "charity", "business"]).default("any"),
  /** How big the organization looks from its own website. */
  size: z.enum(["any", "small", "established", "large"]).default("any"),
  /** new, not_now (set aside) or company (it is a company now). */
  status: z.enum(["new", "not_now", "company"]).default("new"),
  page: z.number().int().min(0).max(1000).default(0),
});
export type LeadFilters = z.infer<typeof leadFilters>;

export function leadsWhere(f: LeadFilters) {
  const p = t.prospects;
  const size = sql<string>`${p.audit}->>'$.size.is'`;
  // Asking for a size by name means wanting to see it, even where that size is usually hidden.
  const shown = f.size === "large" ? ["good", "large"] : f.size === "small" ? ["good", "small"] : ["good"];
  return and(
    f.kind === "any" ? undefined : eq(p.kind, f.kind),
    eq(p.status, f.status),
    f.text ? like(p.name, `%${f.text.replace(/[%_]/g, "")}%`) : undefined,
    f.cities.length ? inArray(p.city, f.cities) : undefined,
    f.categories.length
      ? or(inArray(sql`upper(substr(${p.ntee}, 1, 1))`, f.categories), inArray(p.category, f.categories))
      : undefined,
    f.trades.length ? inArray(p.trade, f.trades) : undefined,
    f.minRevenue !== null ? gte(p.revenue, f.minRevenue) : undefined,
    f.maxRevenue !== null ? lte(p.revenue, f.maxRevenue) : undefined,
    f.website === "none" ? eq(p.websiteStatus, "none") : undefined,
    f.website === "unknown" ? and(isNull(p.audit), sql`${p.websiteStatus} <> 'none'`) : undefined,
    // The grade the list shows as Dated or Very dated: a site that loads and scores four or more for its age.
    f.website === "dated"
      ? and(
          sql`${p.audit}->>'$.loads' = 1`,
          sql`coalesce(${p.audit}->>'$.parked', 0) = 0`,
          sql`cast(${p.audit}->>'$.dated.points' as integer) >= 4`,
        )
      : undefined,
    f.size === "any" ? undefined : f.size === "small" ? inArray(size, ["tiny", "small"]) : eq(size, f.size),
    // Once someone is a company or set aside, hiding them by size would only make them hard to find.
    f.status !== "new" || f.fit === "any"
      ? undefined
      : f.fit === "best"
        ? // Asking for these by name means wanting to see them.
          f.website === "none" || f.website === "unknown"
          ? undefined
          : inArray(p.fit, shown)
        : eq(p.fit, f.fit),
  );
}

// ── Company addresses ────────────────────────────────────────────────────────────────────────────

/** Gives every company that has none its readable name for addresses. Two with the same name get -2, -3. */
export async function nameCompanies() {
  const d = db();
  const all = await d
    .select({ id: t.companies.id, name: t.companies.name, knownAs: t.companies.knownAs, slug: t.companies.slug })
    .from(t.companies);
  const taken = new Set(all.map((one) => one.slug).filter(Boolean));
  for (const one of all) {
    if (one.slug) continue;
    const base = slugOf(one.knownAs ?? one.name);
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    taken.add(slug);
    await d
      .update(t.companies)
      .set({ slug })
      .where(and(eq(t.companies.id, one.id), isNull(t.companies.slug)));
  }
}

/**
 * Gives a company the address that matches its everyday name. Only before anything has been sent to them: after
 * that a link with the old address may be sitting in their inbox, so the address stays as it is.
 */
async function renameAddress(companyId: string) {
  const d = db();
  const [company] = await d.select().from(t.companies).where(eq(t.companies.id, companyId));
  if (!company) return;
  const [thread] = await d
    .select({ id: t.threads.id })
    .from(t.threads)
    .where(eq(t.threads.companyId, companyId))
    .limit(1);
  if (thread || company.touches > 0) return;
  const base = slugOf(company.knownAs ?? company.name);
  const others = await d
    .select({ slug: t.companies.slug })
    .from(t.companies)
    .where(and(like(t.companies.slug, `${base}%`), ne(t.companies.id, companyId)));
  const taken = new Set(others.map((one) => one.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  if (slug !== company.slug) await d.update(t.companies).set({ slug }).where(eq(t.companies.id, companyId));
}

// ── Whole pages ──────────────────────────────────────────────────────────────────────────────────

/** One company with everything its page shows. Found by its readable name, or by its id. */
export async function companyPage(key: string) {
  const d = db();
  // Opened by its readable name, or by its id from a link made before it had one.
  const [row] = await d
    .select()
    .from(t.companies)
    .where(or(eq(t.companies.id, key), eq(t.companies.slug, key)));
  const { portalToken, ...company } = found(row, "That company");
  const by = <T extends { companyId: unknown }>(table: T) =>
    eq(table.companyId as typeof t.deals.companyId, company.id);
  if (!company.slug) {
    await nameCompanies();
    const [named] = await d.select({ slug: t.companies.slug }).from(t.companies).where(eq(t.companies.id, company.id));
    company.slug = named?.slug ?? null;
  }
  const [people, dealRows, tasks, notes, sites, changes, threads, agreements, quotes, invoices, events, [prospect]] =
    await Promise.all([
      d.select().from(t.people).where(by(t.people)).orderBy(asc(t.people.createdAt)),
      d.select().from(t.deals).where(by(t.deals)).orderBy(desc(t.deals.updatedAt)),
      d
        .select()
        .from(t.tasks)
        .where(by(t.tasks))
        .orderBy(sql`${t.tasks.doneAt} is not null`, asc(t.tasks.dueAt)),
      d.select().from(t.notes).where(by(t.notes)).orderBy(desc(t.notes.updatedAt)),
      d
        .select({ site: t.sites, ...deployState })
        .from(t.sites)
        .where(by(t.sites))
        .orderBy(desc(t.sites.createdAt))
        .then((rows) => rows.map(({ site, ...more }) => ({ ...site, ...more }))),
      d.select().from(t.changeRequests).where(by(t.changeRequests)).orderBy(desc(t.changeRequests.createdAt)),
      d.select().from(t.threads).where(by(t.threads)).orderBy(desc(t.threads.lastAt)).limit(100),
      d.select().from(t.agreements).where(by(t.agreements)).orderBy(desc(t.agreements.createdAt)),
      d.select().from(t.quotes).where(by(t.quotes)).orderBy(desc(t.quotes.createdAt)),
      d.select().from(t.invoices).where(by(t.invoices)).orderBy(desc(t.invoices.createdAt)),
      d.select().from(t.events).where(by(t.events)).orderBy(desc(t.events.createdAt)).limit(200),
      d.select().from(t.prospects).where(by(t.prospects)),
    ]);
  return {
    company,
    portalUrl: portalToken ? `${APP_URL()}/portal/${portalToken}` : null,
    /** The link to send them to see their new site. It leads to the preview and notes each time it is opened. */
    previewLink:
      company.slug && sites.some((site) => site.previewDeploy) ? `${SITE_URL()}/preview/${company.slug}` : null,
    /** Where they stand on the way to a live site: the same reading their own page gives them. */
    stage: stageOf({
      preview: sites.some((site) => site.previewDeploy),
      approved: events.some((e) => e.kind === "approved"),
      sent: agreements.some((a) => a.status === "sent"),
      signed: agreements.some((a) => a.status === "signed"),
      paying: company.subscriptionStatus === "active" || company.subscriptionStatus === "trialing",
      sites,
      declined: await deals.declinedNow(company.id),
    }),
    /** Their advertising: the steps to get it running, and where the money stands. Nothing until you start it. */
    ads: await ads.adsOf(company.id),
    /** What you wrote to them, shown at the top of their page. */
    portalNote: (await readSetting<Record<string, string>>("portalNotes"))?.[company.id] ?? "",
    /** Your name, for signing the emails you start from a template. */
    sender: (await profile()).sender,
    phone: (await profile()).phone ?? null,
    people,
    deals: dealRows,
    tasks,
    notes,
    sites,
    changes,
    threads,
    agreements,
    quotes,
    invoices,
    events,
    prospect: prospect ?? null,
    /** Photos they sent with an enquiry from the front page. */
    photos: await intake.intakePhotosOf(company.id).catch(() => []),
  };
}

/** One site with everything its own page shows: where it is served, its company, and its form messages. */
export async function sitePage(id: string) {
  const [row] = await db()
    .select({ site: t.sites, companyName: t.companies.name, portalToken: t.companies.portalToken })
    .from(t.sites)
    .leftJoin(t.companies, eq(t.sites.companyId, t.companies.id))
    .where(eq(t.sites.id, id));
  const { site, companyName, portalToken } = found(row, "That site");
  const messages = await db()
    .select()
    .from(t.submissions)
    .where(eq(t.submissions.siteId, site.id))
    .orderBy(desc(t.submissions.createdAt))
    .limit(300);
  const deploys = await db()
    .select()
    .from(t.siteDeploys)
    .where(eq(t.siteDeploys.siteId, site.id))
    .orderBy(desc(t.siteDeploys.startedAt))
    .limit(40);
  return {
    site,
    incidents: await incidentHistory([site.id], 365),
    // A deploy that never reported back is shown as lost, not as running forever.
    deploys: deploys.map((one) => ({
      ...one,
      status:
        (one.status === "queued" || one.status === "running") && one.startedAt < Date.now() - DEPLOY_WAIT
          ? ("lost" as const)
          : one.status,
    })),
    companyName,
    portalUrl: portalToken ? `${APP_URL()}/portal/${portalToken}` : null,
    messages,
    canDeploy: canDeploy(),
  };
}

/** One conversation with its messages, and any replies drafted for it that are waiting to be read. */
export async function threadPage(id: string) {
  const [row] = await db()
    .select({ thread: t.threads, ...companyCols })
    .from(t.threads)
    .leftJoin(t.companies, eq(t.threads.companyId, t.companies.id))
    .where(eq(t.threads.id, id));
  const { thread, companyName } = found(row, "That conversation");
  const messages = await db()
    .select()
    .from(t.messages)
    .where(eq(t.messages.threadId, id))
    .orderBy(asc(t.messages.sentAt));
  const mailbox = await gmail.connection();
  // Our own addresses, so a reply can copy everyone else who was on the last email.
  const mine = [mailbox?.email, mailbox?.from].filter((one): one is string => !!one);
  return { ...thread, companyName, messages, mine, drafts: await draftsOf(id) };
}

/** Plans, quotes and invoices, as the Money page lists them. */
export async function moneyPage() {
  const d = db();
  const [subscriptions, quotes, invoices] = await Promise.all([
    d
      .select({
        id: t.companies.id,
        name: t.companies.name,
        plan: t.companies.plan,
        status: t.companies.subscriptionStatus,
        introEndsAt: t.companies.introEndsAt,
        firstChargeAt: t.companies.firstChargeAt,
      })
      .from(t.companies)
      .where(isNotNull(t.companies.subscriptionId))
      .orderBy(asc(t.companies.name)),
    d
      .select({
        id: t.quotes.id,
        title: t.quotes.title,
        items: t.quotes.items,
        status: t.quotes.status,
        createdAt: t.quotes.createdAt,
        companyId: t.quotes.companyId,
        stripeInvoiceId: t.quotes.stripeInvoiceId,
        ...companyCols,
      })
      .from(t.quotes)
      .innerJoin(t.companies, eq(t.quotes.companyId, t.companies.id))
      .orderBy(desc(t.quotes.createdAt))
      .limit(200),
    d
      .select({
        id: t.invoices.id,
        number: t.invoices.number,
        status: t.invoices.status,
        cents: t.invoices.cents,
        fullCents: t.invoices.fullCents,
        url: t.invoices.url,
        createdAt: t.invoices.createdAt,
        companyId: t.invoices.companyId,
        ...companyCols,
      })
      .from(t.invoices)
      .leftJoin(t.companies, eq(t.invoices.companyId, t.companies.id))
      .orderBy(desc(t.invoices.createdAt))
      .limit(200),
  ]);
  const pays = subscriptions.length ? await payingNow() : {};
  return {
    subscriptions: subscriptions.map((s) => ({ ...s, pays: pays[s.id] ?? null })),
    quotes,
    invoices,
    stripe: await stripeReady(),
  };
}

// ── Drafted replies ──────────────────────────────────────────────────────────────────────────────

/** The replies drafted for one conversation and not yet sent or thrown away, newest first. */
export const draftsOf = (threadId: string) =>
  db().select().from(t.mailDrafts).where(eq(t.mailDrafts.threadId, threadId)).orderBy(desc(t.mailDrafts.createdAt));

/**
 * Leaves a reply in a conversation for you to read. It is kept beside the conversation and nothing sends it: you
 * put it in the reply box, change what you like and press Send yourself.
 */
export async function saveDraft(threadId: string, body: string, by: string) {
  const text = body.trim();
  if (!text) throw new Problem("Write the reply first.");
  if (text.length > 50_000) throw new Problem("That reply is too long.");
  const [thread] = await db().select().from(t.threads).where(eq(t.threads.id, threadId));
  found(thread, "That conversation");
  const [draft] = await db().insert(t.mailDrafts).values({ threadId, body: text, by }).returning();
  return draft!;
}

/** Throws a drafted reply away: it was sent, or it was not wanted. */
export async function dropDraft(id: string): Promise<void> {
  await db().delete(t.mailDrafts).where(eq(t.mailDrafts.id, id));
}
