import { createServerFn } from "@tanstack/react-start";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { isBuilding } from "../lib/activity.ts";
import { fillAgreement, STARTER, type Template, valuesFor } from "../lib/agreement.ts";
import { DIRECTIONS } from "../lib/directions.ts";
import { DAY, titleCase } from "../lib/format.ts";
import { dashUrl } from "../lib/hosts.ts";
import { nextStep, slugOf } from "../lib/outreach.ts";
import { packOf } from "../lib/pack.ts";
import { BUSINESS_CATEGORIES, hostName } from "../lib/places.ts";
import {
  eachMonth,
  isPlan,
  MOST_FREE_MONTHS,
  OPEN_STAGES,
  optionOf,
  PLANS,
  slugProblem,
  STAGES,
  termsOf,
} from "../lib/plans.ts";
import { stageOf } from "../lib/portal.ts";
import { isJudging } from "../lib/prototype.ts";
import { claudeReady, readSearch, writeReply } from "./claude.server.ts";
import * as keys from "./connections.server.ts";
import {
  APP_URL,
  db,
  found,
  log,
  previewUrl,
  Problem,
  profile,
  readSetting,
  secretToken,
  SITE_URL,
  writeSetting,
} from "./core.server.ts";
import * as deals from "./deals.server.ts";
import * as gmail from "./gmail.server.ts";
import { owner } from "./guard.ts";
import * as intake from "./intake.server.ts";
import { openverseState, pexelsAccepts, pixabayAccepts } from "./photos.server.ts";
import * as places from "./places.server.ts";
import * as find from "./prospects.server.ts";
import * as prototypes from "./prototypes.server.ts";
import {
  bareDomain,
  canDeploy,
  DEPLOY_WAIT,
  deployLog,
  domainState,
  cloudflareStatus,
  hostnameState,
  incidentHistory,
  startDeploy,
  visitors,
} from "./sites.server.ts";
import { invoiceQuote, stripeLive, stripeReady } from "./stripe.server.ts";
import { keepWith, offerFor, payingNow, saveOffer, signedTerms, termsByAgreement } from "./terms.server.ts";

const id = z.object({ id: z.string().min(1) });

// ── Records: companies, people, deals, tasks, notes, sites, change requests ──────────────────────

const short = z.string().trim().max(500);
const optional = short.nullable().transform((v) => v || null);
const cents = z.number().int().min(0).max(100_000_00);
const time = z.number().int().nullable();

/** What may be written to each table. Anything not listed here cannot be changed from the browser. */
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
  people: z.object({ name: short.min(1), email: optional, phone: optional, title: optional, companyId: optional }),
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
    replacesDesign: z.boolean(),
    brief: z.string().max(50_000).nullable(),
    notifyEmail: optional,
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
const TABLES = {
  companies: t.companies,
  people: t.people,
  deals: t.deals,
  tasks: t.tasks,
  notes: t.notes,
  sites: t.sites,
  changeRequests: t.changeRequests,
};
const tableName = z.enum(Object.keys(FIELDS) as [Table, ...Table[]]);
const STAMPED = new Set<Table>(["companies", "people", "deals", "notes", "sites"]);

const NICE: Record<string, string> = {
  companyId: "company",
  nextStep: "next step",
  nextStepAt: "next step date",
  introducedBy: "introduced by",
  knownAs: "everyday name",
  contactName: "who to write to",
  notifyEmail: "form email",
  byHand: "working by hand",
  replacesDesign: "shown in place of the early design",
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
    (table === "people" || table === "companies") &&
    typeof values.email === "string" &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)
  ) {
    throw new Problem("That email address does not look right.");
  }
}

export const createRecord = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ table: tableName, values: z.record(z.string(), z.any()) }))
  .handler(async ({ data }) => {
    const values = FIELDS[data.table].partial().parse(data.values) as Record<string, unknown>;
    await check(data.table, values);
    const newId = crypto.randomUUID();
    const extra =
      data.table === "deals"
        ? { position: Date.now(), monthly: PLANS.managed.monthly, setup: PLANS.managed.setup }
        : {};
    await db()
      .insert(TABLES[data.table])
      .values({ ...extra, ...values, id: newId } as never);
    const companyId = data.table === "companies" ? newId : (values.companyId as string | undefined);
    const title: Record<Table, string> = {
      companies: "Company created",
      people: `Added ${values.name}`,
      deals: `Deal created: ${values.name}`,
      tasks: `Task added: ${values.title}`,
      notes: "Note added",
      sites: `Site created: ${values.name}`,
      changeRequests: `Change requested: ${values.title}`,
    };
    if (companyId)
      await log(
        companyId,
        data.table === "notes"
          ? "note"
          : data.table === "tasks"
            ? "task"
            : data.table === "changeRequests"
              ? "change"
              : "created",
        title[data.table],
        data.table === "notes" ? String(values.title || "") : null,
      );
    return { id: newId };
  });

export const updateRecord = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ table: tableName, id: z.string(), values: z.record(z.string(), z.any()) }))
  .handler(async ({ data }) => {
    const values = FIELDS[data.table].partial().parse(data.values) as Record<string, unknown>;
    if (Object.keys(values).length === 0) return;
    await check(data.table, values, data.id);
    const table = TABLES[data.table] as typeof t.companies;
    const [before] = (await db().select().from(table).where(eq(table.id, data.id))) as Record<string, unknown>[];
    found(before);
    if (data.table === "changeRequests" && values.status) values.doneAt = values.status === "done" ? Date.now() : null;
    await db()
      .update(table)
      .set({ ...values, ...(STAMPED.has(data.table) ? { updatedAt: Date.now() } : {}) } as never)
      .where(eq(table.id, data.id));

    const companyId = data.table === "companies" ? data.id : ((before!.companyId as string | null) ?? null);
    if (!companyId) return;
    if (data.table === "companies" && "knownAs" in values && values.knownAs !== before!.knownAs)
      await renameAddress(companyId);
    if (data.table === "deals" && values.stage && values.stage !== before!.stage) {
      await log(
        companyId,
        "stage",
        `Moved to ${optionOf(STAGES, values.stage as string).label}`,
        `From ${optionOf(STAGES, before!.stage as string).label}`,
      );
    } else if (data.table === "tasks" && values.doneAt && !before!.doneAt) {
      await log(companyId, "task", `Finished: ${before!.title}`);
    } else if (data.table === "changeRequests" && values.status === "done" && before!.status !== "done") {
      await log(companyId, "change", `Change done: ${before!.title}`);
    } else if (data.table === "companies" || data.table === "sites") {
      const changed = Object.keys(values).filter(
        (k) => values[k] !== before![k] && k !== "description" && k !== "brief",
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
        );
    }
  });

export const deleteRecord = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ table: tableName, ids: z.array(z.string()).min(1).max(200) }))
  .handler(async ({ data }) => {
    if (data.table === "companies") {
      const [signed] = await db()
        .select({ id: t.agreements.id })
        .from(t.agreements)
        .where(and(inArray(t.agreements.companyId, data.ids), eq(t.agreements.status, "signed")))
        .limit(1);
      if (signed)
        throw new Problem("A company with a signed agreement cannot be deleted. Mark it as a past client instead.");
    }
    // A deleted company's lead goes back to the lead finder as set aside, since it is no longer a company.
    if (data.table === "companies") await find.releaseLeads(data.ids);
    const table = TABLES[data.table] as typeof t.companies;
    await db().delete(table).where(inArray(table.id, data.ids));
  });

// ── Lists ────────────────────────────────────────────────────────────────────────────────────────

const companyCols = { companyName: t.companies.name };

// Written out in full: Drizzle shortens the column to "id" here, which would compare the inner table with itself.
export const listCompanies = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const rows = await db()
      .select({
        company: t.companies,
        people: sql<number>`(select count(*) from people where people.companyId = companies.id)`,
        stage: sql<
          string | null
        >`(select stage from deals where deals.companyId = companies.id order by deals.updatedAt desc limit 1)`,
        lastAt: sql<number | null>`(select max(createdAt) from events where events.companyId = companies.id)`,
        // 2: a design they can open. 1: a design only you can see. Nothing: none yet.
        design: sql<
          number | null
        >`(select max(case when p.sharedVersion is not null and p.expiresAt > ${Date.now()} then 2 else 1 end)
          from prototypes p where p.companyId = companies.id
          and exists (select 1 from prototype_versions v where v.prototypeId = p.id))`,
      })
      .from(t.companies)
      .orderBy(sql`lower(coalesce(${t.companies.knownAs}, ${t.companies.name}))`);
    return rows.map(({ company, design, ...more }) => ({
      ...company,
      portalToken: undefined,
      ...more,
      // What to do next to win it, from where its outreach stands.
      next: nextStep({ ...company, design }),
    }));
  });

export const listPeople = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() =>
    db()
      .select({
        id: t.people.id,
        name: t.people.name,
        email: t.people.email,
        phone: t.people.phone,
        title: t.people.title,
        companyId: t.people.companyId,
        createdAt: t.people.createdAt,
        ...companyCols,
      })
      .from(t.people)
      .leftJoin(t.companies, eq(t.people.companyId, t.companies.id))
      .orderBy(asc(t.people.name)),
  );

export const listDeals = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() =>
    db()
      .select({
        id: t.deals.id,
        name: t.deals.name,
        companyId: t.deals.companyId,
        stage: t.deals.stage,
        monthly: t.deals.monthly,
        setup: t.deals.setup,
        nextStep: t.deals.nextStep,
        nextStepAt: t.deals.nextStepAt,
        position: t.deals.position,
        updatedAt: t.deals.updatedAt,
        ...companyCols,
      })
      .from(t.deals)
      .leftJoin(t.companies, eq(t.deals.companyId, t.companies.id))
      .orderBy(asc(t.deals.position)),
  );

export const listTasks = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() =>
    db()
      .select({
        id: t.tasks.id,
        title: t.tasks.title,
        companyId: t.tasks.companyId,
        dueAt: t.tasks.dueAt,
        doneAt: t.tasks.doneAt,
        createdAt: t.tasks.createdAt,
        ...companyCols,
      })
      .from(t.tasks)
      .leftJoin(t.companies, eq(t.tasks.companyId, t.companies.id))
      .where(or(isNull(t.tasks.doneAt), gt(t.tasks.doneAt, Date.now() - 14 * DAY)))
      .orderBy(
        sql`${t.tasks.doneAt} is not null`,
        sql`${t.tasks.dueAt} is null`,
        asc(t.tasks.dueAt),
        desc(t.tasks.createdAt),
      ),
  );

/** Whether a site is being deployed right now, and whether its latest deploy failed. */
const deployState = {
  building: sql<number>`(select count(*) from site_deploys d where d.siteId = ${t.sites.id} and d.status in ('queued','running') and d.startedAt > (unixepoch() * 1000 - ${DEPLOY_WAIT}))`,
  lastFailed: sql<number>`coalesce((select d.status = 'failed' from site_deploys d where d.siteId = ${t.sites.id} order by d.startedAt desc limit 1), 0)`,
};

export const listSites = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() =>
    db()
      .select({
        site: t.sites,
        ...companyCols,
        plan: t.companies.plan,
        forms: sql<number>`(select count(*) from submissions where submissions.siteId = ${t.sites.id})`,
        ...deployState,
      })
      .from(t.sites)
      .leftJoin(t.companies, eq(t.sites.companyId, t.companies.id))
      .orderBy(desc(t.sites.updatedAt))
      .then((rows) => rows.map(({ site, ...more }) => ({ ...site, ...more }))),
  );

export const listChanges = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() =>
    db()
      .select({ change: t.changeRequests, ...companyCols })
      .from(t.changeRequests)
      .innerJoin(t.companies, eq(t.changeRequests.companyId, t.companies.id))
      .orderBy(desc(t.changeRequests.createdAt))
      .limit(300)
      .then((rows) => rows.map(({ change, ...more }) => ({ ...change, ...more }))),
  );

/** One site with everything its own page shows: where it is served, its company, and its form messages. */
export const getSite = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60) }))
  .handler(async ({ data }) => {
    const [row] = await db()
      .select({ site: t.sites, companyName: t.companies.name, portalToken: t.companies.portalToken })
      .from(t.sites)
      .leftJoin(t.companies, eq(t.sites.companyId, t.companies.id))
      .where(eq(t.sites.id, data.id));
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
  });

/** Starts a deploy of the site as it stands in the sites repository. */
export const deploySite = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60), stage: z.enum(["preview", "live"]) }))
  .handler(({ data }) => startDeploy(data.id, data.stage));

/**
 * Sets a client's domain and deploys the site for it. This is the only place a domain is typed: the deploy is
 * built for it and registers www.<domain> with Cloudflare, and the client then adds one record on their side.
 */
export const setSiteDomain = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60), domain: z.string().max(260) }))
  .handler(async ({ data }) => {
    const domain = bareDomain(data.domain);
    const [taken] = await db()
      .select({ name: t.sites.name })
      .from(t.sites)
      .where(and(eq(t.sites.domain, domain), ne(t.sites.id, data.id)));
    if (taken) throw new Problem(`${domain} is already the domain of ${taken.name}.`);
    const [was] = await db().select().from(t.sites).where(eq(t.sites.id, data.id));
    const site = found(was, "That site");
    // A new domain starts its connection over: nothing known about the old one says anything about this one.
    if (site.domain !== domain) {
      await db()
        .update(t.sites)
        .set({
          domain,
          health: null,
          downSince: null,
          status: site.status === "live" ? "review" : site.status,
          updatedAt: Date.now(),
        })
        .where(eq(t.sites.id, data.id));
      await db()
        .update(t.siteIncidents)
        .set({ endedAt: Date.now() })
        .where(and(eq(t.siteIncidents.siteId, data.id), isNull(t.siteIncidents.endedAt)));
    }
    return { domain, ...(await startDeploy(data.id, "live")) };
  });

/** How every site is doing: what Cloudflare says now, and each problem over the last thirty days. */
export const getSitesStatus = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => ({ cloudflare: await cloudflareStatus(), incidents: await incidentHistory() }));

/** One deploy's steps and the end of its log, from GitHub. */
export const getDeployLog = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60) }))
  .handler(({ data }) => deployLog(data.id));

/** What Cloudflare holds for a site's own domain: the registration of its www address and its certificate. */
export const getHostname = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60) }))
  .handler(async ({ data }) => {
    const [site] = await db().select({ domain: t.sites.domain }).from(t.sites).where(eq(t.sites.id, data.id));
    if (!site?.domain) throw new Problem("This site has no domain yet.");
    return hostnameState(site.domain);
  });

/** Visitors to one of a site's two addresses. */
export const getVisitors = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(
    z.object({ id: z.string().max(60), where: z.enum(["preview", "live"]), days: z.number().int().min(1).max(90) }),
  )
  .handler(async ({ data }) => {
    const [site] = await db().select().from(t.sites).where(eq(t.sites.id, data.id));
    const host =
      data.where === "live" ? site?.domain && `www.${site.domain}` : site?.slug && `${site.slug}.morgannstovold.com`;
    if (!host) throw new Problem("This site has no such address yet.");
    return visitors(host, data.days);
  });

/** The same check the client's page runs on their domain, from the site's own page. */
export const checkSiteDomain = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60) }))
  .handler(({ data }) => domainState(data.id));

export const searchAll = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ q: z.string().max(100) }))
  .handler(async ({ data }) => {
    const q = `%${data.q.trim().replace(/[%_]/g, "")}%`;
    const d = db();
    const [companies, people, dealRows] = await Promise.all([
      d
        .select({ id: t.companies.id, name: t.companies.name, sub: t.companies.city })
        .from(t.companies)
        .where(like(t.companies.name, q))
        .orderBy(desc(t.companies.updatedAt))
        .limit(6),
      d
        .select({ id: t.people.id, name: t.people.name, sub: t.people.email, companyId: t.people.companyId })
        .from(t.people)
        .where(or(like(t.people.name, q), like(t.people.email, q)))
        .limit(5),
      d
        .select({ id: t.deals.id, name: t.deals.name, companyId: t.deals.companyId, stage: t.deals.stage })
        .from(t.deals)
        .where(like(t.deals.name, q))
        .limit(4),
    ]);
    return { companies, people, deals: dealRows };
  });

/** Gives every company that has none its readable name for addresses. Two with the same name get -2, -3. */
async function nameCompanies() {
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

const slugs = () => db().select({ id: t.companies.id, slug: t.companies.slug }).from(t.companies);

/** Every company's readable address name, so links across Studio can use it. */
export const listCompanyNames = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const first = await slugs();
    if (first.every((one) => one.slug)) return first;
    await nameCompanies();
    return slugs();
  });

// ── One company ──────────────────────────────────────────────────────────────────────────────────

export const getCompany = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(id)
  .handler(async ({ data }) => {
    const d = db();
    // Opened by its readable name, or by its id from a link made before it had one.
    const [row] = await d
      .select()
      .from(t.companies)
      .where(or(eq(t.companies.id, data.id), eq(t.companies.slug, data.id)));
    const { portalToken, ...company } = found(row, "That company");
    const by = <T extends { companyId: unknown }>(table: T) =>
      eq(table.companyId as typeof t.deals.companyId, company.id);
    if (!company.slug) {
      await nameCompanies();
      const [named] = await d
        .select({ slug: t.companies.slug })
        .from(t.companies)
        .where(eq(t.companies.id, company.id));
      company.slug = named?.slug ?? null;
    }
    const [
      people,
      dealRows,
      tasks,
      notes,
      sites,
      designs,
      changes,
      threads,
      agreements,
      quotes,
      invoices,
      events,
      [prospect],
    ] = await Promise.all([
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
      prototypes.list(by(t.prototypes)),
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
      /** Where they stand on the way to a live site: the same reading their own page gives them. */
      stage: stageOf({
        prototype: designs.some((p) => p.sharedVersion !== null) || sites.some((site) => site.previewDeploy),
        approved: events.some((e) => e.kind === "approved"),
        sent: agreements.some((a) => a.status === "sent"),
        signed: agreements.some((a) => a.status === "signed"),
        paying: company.subscriptionStatus === "active" || company.subscriptionStatus === "trialing",
        sites,
        declined: await deals.declinedNow(company.id),
      }),
      /** What you wrote to them, shown at the top of their page. */
      portalNote: (await readSetting<Record<string, string>>("portalNotes"))?.[company.id] ?? "",
      appUrl: APP_URL(),
      /** The main address, where a shared preview is shown under the company's readable name. */
      siteUrl: SITE_URL(),
      /** Your name, for signing the emails you start from a template. */
      sender: (await profile()).sender,
      phone: (await profile()).phone ?? null,
      people,
      deals: dealRows,
      tasks,
      notes,
      sites,
      designs,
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
  });

async function openPortal(companyId: string): Promise<string> {
  const [row] = await db()
    .select({ token: t.companies.portalToken })
    .from(t.companies)
    .where(eq(t.companies.id, companyId));
  const existing = found(row, "That company").token;
  if (existing) return existing;
  const token = secretToken();
  await db().update(t.companies).set({ portalToken: token }).where(eq(t.companies.id, companyId));
  return token;
}

/** Saves your own words to one client, shown at the top of their private page. Empty takes the note away. */
export const savePortalNote = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), note: z.string().trim().max(2000) }))
  .handler(async ({ data }) => {
    const { [data.id]: _old, ...others } = (await readSetting<Record<string, string>>("portalNotes")) ?? {};
    await writeSetting("portalNotes", data.note ? { ...others, [data.id]: data.note } : others);
  });

export const setPortal = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), on: z.boolean() }))
  .handler(async ({ data }) => {
    if (data.on) await openPortal(data.id);
    else await db().update(t.companies).set({ portalToken: null }).where(eq(t.companies.id, data.id));
    await log(
      data.id,
      "edit",
      data.on ? "Client page switched on" : "Client page switched off, and its link no longer works",
    );
  });

// ── Home ─────────────────────────────────────────────────────────────────────────────────────────

export const getHome = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const d = db();
    const now = Date.now();
    const endOfDay = now + DAY;
    const deal = {
      id: t.deals.id,
      name: t.deals.name,
      companyId: t.deals.companyId,
      stage: t.deals.stage,
      nextStep: t.deals.nextStep,
      nextStepAt: t.deals.nextStepAt,
      updatedAt: t.deals.updatedAt,
      ...companyCols,
    };
    const [quiet, tasks, changes, unread, [clients], [open], queue, events, sites] = await Promise.all([
      // Every open deal needs a next step and a date. These have none, or the date has gone by.
      d
        .select(deal)
        .from(t.deals)
        .leftJoin(t.companies, eq(t.deals.companyId, t.companies.id))
        .where(
          and(
            inArray(t.deals.stage, OPEN_STAGES),
            or(isNull(t.deals.nextStepAt), lt(t.deals.nextStepAt, now), lt(t.deals.updatedAt, now - 14 * DAY)),
          ),
        )
        .orderBy(asc(t.deals.updatedAt))
        .limit(8),
      d
        .select({
          id: t.tasks.id,
          title: t.tasks.title,
          dueAt: t.tasks.dueAt,
          doneAt: t.tasks.doneAt,
          companyId: t.tasks.companyId,
          ...companyCols,
        })
        .from(t.tasks)
        .leftJoin(t.companies, eq(t.tasks.companyId, t.companies.id))
        .where(and(isNull(t.tasks.doneAt), lte(t.tasks.dueAt, endOfDay)))
        .orderBy(asc(t.tasks.dueAt))
        .limit(8),
      d
        .select({
          id: t.changeRequests.id,
          title: t.changeRequests.title,
          size: t.changeRequests.size,
          status: t.changeRequests.status,
          companyId: t.changeRequests.companyId,
          createdAt: t.changeRequests.createdAt,
          ...companyCols,
        })
        .from(t.changeRequests)
        .innerJoin(t.companies, eq(t.changeRequests.companyId, t.companies.id))
        .where(sql`${t.changeRequests.status} <> 'done'`)
        .orderBy(asc(t.changeRequests.createdAt))
        .limit(8),
      d
        .select({
          id: t.threads.id,
          subject: t.threads.subject,
          snippet: t.threads.snippet,
          lastAt: t.threads.lastAt,
          ...companyCols,
        })
        .from(t.threads)
        .leftJoin(t.companies, eq(t.threads.companyId, t.companies.id))
        .where(eq(t.threads.unread, true))
        .orderBy(desc(t.threads.lastAt))
        .limit(6),
      d
        .select({
          n: sql<number>`count(*)`,
        })
        .from(t.companies)
        .where(inArray(t.companies.subscriptionStatus, ["active", "trialing"])),
      d
        .select({ n: sql<number>`count(*)`, monthly: sql<number>`coalesce(sum(${t.deals.monthly}), 0)` })
        .from(t.deals)
        .where(inArray(t.deals.stage, OPEN_STAGES)),
      d
        .select({ n: sql<number>`count(*)` })
        .from(t.companies)
        .where(dueToday()),
      d
        .select({
          id: t.events.id,
          kind: t.events.kind,
          title: t.events.title,
          actor: t.events.actor,
          createdAt: t.events.createdAt,
          companyId: t.events.companyId,
          ...companyCols,
        })
        .from(t.events)
        .leftJoin(t.companies, eq(t.events.companyId, t.companies.id))
        .orderBy(desc(t.events.createdAt))
        .limit(12),
      d
        .select({ n: sql<number>`count(*)` })
        .from(t.sites)
        .where(eq(t.sites.status, "live")),
    ]);
    return {
      quiet,
      tasks,
      changes,
      unread,
      events,
      clients: clients!.n,
      // Nothing to add up until somebody pays.
      mrr: clients!.n
        ? Object.values(await payingNow(["active", "trialing"])).reduce((sum, pays) => sum + eachMonth(pays), 0)
        : 0,
      open: open!,
      queue: queue[0]!.n,
      live: sites[0]!.n,
    };
  });

/** Small numbers beside the menu items. */
export const getCounts = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const d = db();
    const n = { n: sql<number>`count(*)` };
    const [[inbox], [queue], [changes], [tasks], [enquiries]] = await Promise.all([
      d.select(n).from(t.threads).where(eq(t.threads.unread, true)),
      d.select(n).from(t.companies).where(dueToday()),
      d.select(n).from(t.changeRequests).where(eq(t.changeRequests.status, "new")),
      d
        .select(n)
        .from(t.tasks)
        .where(and(isNull(t.tasks.doneAt), lte(t.tasks.dueAt, Date.now() + DAY))),
      // The sidebar must still load on a copy whose database has not been given this table yet.
      d
        .select(n)
        .from(t.intakes)
        .where(eq(t.intakes.status, "new"))
        .catch(() => [{ n: 0 }]),
    ]);
    const me = await profile();
    return {
      inbox: inbox!.n,
      queue: queue!.n,
      changes: changes!.n,
      tasks: tasks!.n,
      intake: enquiries!.n,
      studio: me.studio,
    };
  });

// ── Intake ───────────────────────────────────────────────────────────────────────────────────────

export const listIntakes = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() => intake.listIntakes());

export const addIntake = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => intake.addIntake(data.id));

export const markIntake = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(64), junk: z.boolean() }))
  .handler(({ data }) => intake.markIntake(data.id, data.junk));

export const clearJunk = createServerFn({ method: "POST" })
  .middleware([owner])
  .handler(() => intake.clearJunk());

/** For the public front page: the key its form shows Cloudflare's check with. Empty when there is none. */
export const intakeCheck = createServerFn({ method: "GET" }).handler(async () => ({
  siteKey: (await keys.has("turnstileSecret")) ? await keys.credential("turnstileSite") : "",
  /** Where the owner signs in. */
  studio: dashUrl(APP_URL(), "/"),
}));

// ── Lead finder ──────────────────────────────────────────────────────────────────────────────────

function dueToday(): SQL {
  // Companies with a first email to send, and ones with no reply after the wait: a reminder to call, visit or
  // write again.
  return or(
    eq(t.companies.outreach, "queued"),
    and(eq(t.companies.outreach, "contacted"), lt(t.companies.touches, 3), lte(t.companies.nextTouchAt, Date.now())),
  )!;
}

const filters = z.object({
  text: z.string().max(100).default(""),
  cities: z.array(z.string()).default([]),
  /** IRS letters for charities, names for businesses. */
  categories: z.array(z.string().max(40)).default([]),
  minRevenue: z.number().nullable().default(null),
  maxRevenue: z.number().nullable().default(null),
  website: z.enum(["any", "dated", "none", "unknown"]).default("any"),
  /** best = worth a look: graded well, or not graded yet. */
  fit: z.enum(["best", "weak", "unsure", "modern", "none", "small", "large", "gone", "any"]).default("best"),
  kind: z.enum(["any", "charity", "business"]).default("any"),
  /** How big the organization looks from its own website. */
  size: z.enum(["any", "small", "established", "large"]).default("any"),
  /** new, not_now (set aside) or company (it is a company now). */
  status: z.enum(["new", "not_now", "company"]).default("new"),
  page: z.number().int().min(0).max(1000).default(0),
});
export type LeadFilters = z.infer<typeof filters>;
const PAGE = 50;

function leadsWhere(f: LeadFilters) {
  const p = t.prospects;
  const size = sql<string>`coalesce(${p.audit}->>'$.review.size', ${p.audit}->>'$.size.is')`;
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
    f.minRevenue !== null ? gte(p.revenue, f.minRevenue) : undefined,
    f.maxRevenue !== null ? lte(p.revenue, f.maxRevenue) : undefined,
    f.website === "none" ? eq(p.websiteStatus, "none") : undefined,
    f.website === "unknown" ? and(isNull(p.audit), sql`${p.websiteStatus} <> 'none'`) : undefined,
    f.website === "dated" ? eq(p.fit, "good") : undefined,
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

export const listProspects = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(filters)
  .handler(async ({ data: f }) => {
    await find.rescoreAll();
    const p = t.prospects;
    const where = leadsWhere(f);
    const [rows, [count], waiting, me, groups] = await Promise.all([
      db()
        .select()
        .from(p)
        .where(where)
        .orderBy(desc(sql`${p.fit} = 'good'`), desc(p.score), asc(p.name))
        .limit(PAGE)
        .offset(f.page * PAGE),
      db()
        .select({ n: sql<number>`count(*)` })
        .from(p)
        .where(where),
      find.waitingForCheck(),
      profile(),
      db()
        .select({ status: p.status, fit: p.fit, n: sql<number>`count(*)` })
        .from(p)
        .groupBy(p.status, p.fit),
    ]);
    return {
      rows,
      total: count!.n,
      pages: Math.ceil(count!.n / PAGE),
      waiting,
      hidden: Object.fromEntries(groups.filter((g) => g.status === "new").map((g) => [g.fit, g.n])),
      cities: me.cities,
      state: me.state,
      claude: await claudeReady(),
      any: groups.length > 0,
    };
  });

const area = z.object({ state: z.string().trim().length(2, "Use a two-letter state, such as CA.") });
const cityName = z.string().trim().min(1).max(80);

/** Remembers where you look for clients, for the filters and the next search. */
async function remember(state: string, cities: readonly string[]): Promise<void> {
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

/** One city at a time, so the window can show how far it is. */
export const findBusinesses = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(area.extend({ city: cityName, withoutWebsite: z.boolean() }))
  .handler(async ({ data }) => {
    const city = titleCase(data.city);
    const out = await places.findBusinesses(city, data.state, data.withoutWebsite);
    await remember(data.state, [city]);
    return out;
  });

/** Whether websites are being graded, how many are left, and how many the run started with. */
export const gradingStatus = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() => find.gradingStatus());

export const getLead = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => find.getProspect(data.id));

export const importCharities = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(area.extend({ cities: z.array(cityName).min(1).max(60) }))
  .handler(async ({ data }) => {
    const out = await find.importIrs(data.state, data.cities);
    await remember(data.state, data.cities.map(titleCase));
    return out;
  });

export const describeSearch = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ text: z.string().trim().min(3).max(500) }))
  .handler(async ({ data }) => {
    const me = await profile();
    const { value } = await readSearch(data.text, me.cities);
    return {
      ...value,
      cities: value.cities.filter((c) => me.cities.includes(c)),
      categories: value.categories.filter((c) => /^[A-Z]$/.test(c) || BUSINESS_CATEGORIES.includes(c)),
    };
  });

const lead = z.object({
  website: optional,
  websiteStatus: z.enum(["unknown", "none", "found"]),
  email: optional,
  phone: optional,
  contactName: optional,
  introducedBy: optional,
  /** A lead becomes a company by being added to outreach, never by a change here. */
  status: z.enum(["new", "not_now"]),
  name: short.min(1),
  city: optional,
  kind: z.enum(["charity", "business"]),
});

export const addProspect = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(lead.pick({ name: true, city: true, kind: true, website: true }))
  .handler(async ({ data }) => {
    const website = data.website ? find.publicUrl(data.website).href : null;
    if (website) await find.freeHost(website);
    const [row] = await db()
      .insert(t.prospects)
      .values({
        ...data,
        website,
        host: hostName(website) ?? null,
        websiteStatus: website ? "found" : "unknown",
        state: (await profile()).state,
      })
      .returning({ id: t.prospects.id });
    await find.rescore(row!.id);
    return { id: row!.id };
  });

export const updateProspect = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), values: lead.partial() }))
  .handler(async ({ data }) => {
    const before = await find.getProspect(data.id);
    const values: Partial<typeof t.prospects.$inferInsert> = { ...data.values };
    if (values.email && (await gmail.isSuppressed(values.email)))
      throw new Problem("That address asked not to be contacted, or it bounced.");
    if (values.website !== undefined && values.website !== before.website) {
      if (values.website) {
        values.website = find.publicUrl(values.website).href;
        await find.freeHost(values.website, data.id);
      }
      values.host = hostName(values.website) ?? null;
      values.websiteStatus = values.website ? "found" : "unknown";
      Object.assign(values, { audit: null, checkedAt: null, checkNote: null });
    }
    if (values.websiteStatus === "none")
      Object.assign(values, { website: null, host: null, audit: null, checkNote: null });
    // A lead that is a company stays one. Setting it aside is done on the company.
    if (before.companyId) delete values.status;
    await db().update(t.prospects).set(values).where(eq(t.prospects.id, data.id));
    await find.rescore(data.id);
  });

export const queueProspects = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ ids: z.array(z.string()).min(1).max(50) }))
  .handler(async ({ data }) => {
    for (const one of data.ids) await find.promote(one);
  });

export const auditProspect = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), review: z.boolean().default(false) }))
  .handler(({ data }) => find.audit(data.id, data.review));

export const discoverProspect = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => find.discover(data.id));

// ── Outreach ─────────────────────────────────────────────────────────────────────────────────────

export const getQueue = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const d = db();
    const [due, waiting, sent, me, google] = await Promise.all([
      d
        .select()
        .from(t.companies)
        .where(dueToday())
        // Follow-ups first, then first emails, each with the one touched longest ago on top.
        .orderBy(sql`${t.companies.outreach} = 'queued'`, asc(t.companies.updatedAt))
        .limit(100),
      d
        .select()
        .from(t.companies)
        .where(and(eq(t.companies.outreach, "contacted"), gt(t.companies.nextTouchAt, Date.now())))
        .orderBy(asc(t.companies.nextTouchAt))
        .limit(100),
      find.sentToday(),
      profile(),
      gmail.connection(),
    ]);
    const ids = due.map((c) => c.id);
    const ready = ids.length
      ? await d
          .select({
            companyId: t.prototypes.companyId,
            token: t.prototypes.token,
            shared: sql<number>`${t.prototypes.sharedVersion} is not null and ${t.prototypes.expiresAt} > ${Date.now()}`,
          })
          .from(t.prototypes)
          .where(
            and(
              inArray(t.prototypes.companyId, ids),
              sql`exists (select 1 from prototype_versions v where v.prototypeId = ${t.prototypes.id})`,
            ),
          )
          .orderBy(asc(t.prototypes.createdAt))
      : [];
    return {
      // Without the key to their private page, which no list needs.
      due: due.map((c) => ({ ...c, portalToken: undefined })),
      waiting: waiting.map((c) => ({ ...c, portalToken: undefined })),
      sent,
      limit: me.dailyLimit,
      address: me.address,
      sender: me.sender,
      signature: [me.phone, me.website],
      gmail: google ? (google.from ?? google.email) : null,
      claude: await claudeReady(),
      /** The ones a client can open, which is what the email may link to. */
      prototypes: Object.fromEntries(ready.filter((c) => c.shared).map((c) => [c.companyId, c.token])),
      /** Every one with a page, shared or not, for you to look at beside the email. */
      previews: Object.fromEntries(ready.map((c) => [c.companyId, c.token])),
    };
  });

/** Sets a company aside, or puts it back to be written to. */
export const setOutreach = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ companyId: z.string(), state: z.enum(["queued", "not_now"]) }))
  .handler(({ data }) => find.setOutreach(data.companyId, data.state));

// These three take the company's id.
export const draftOutreach = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), claude: z.boolean() }))
  .handler(({ data }) => find.draft(data.id, data.claude));
export const sendOutreach = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), subject: short.min(1), body: z.string().trim().min(1).max(10_000) }))
  .handler(({ data }) => find.sendOutreach(data.id, data.subject, data.body));
export const logTouch = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), how: z.enum(["call", "visit"]), note: z.string().max(2000) }))
  .handler(({ data }) => find.logTouch(data.id, data.how, data.note));

// ── Inbox ────────────────────────────────────────────────────────────────────────────────────────

export const listThreads = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const [rows, google] = await Promise.all([
      db()
        .select({ thread: t.threads, ...companyCols })
        .from(t.threads)
        .leftJoin(t.companies, eq(t.threads.companyId, t.companies.id))
        .orderBy(desc(t.threads.lastAt))
        .limit(200),
      gmail.connection(),
    ]);
    return {
      threads: rows.map(({ thread, ...more }) => ({ ...thread, ...more })),
      gmail: google ? { email: google.email, syncedAt: google.syncedAt ?? null, error: google.error ?? null } : null,
    };
  });

export const getThread = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(id)
  .handler(async ({ data }) => {
    const [row] = await db()
      .select({ thread: t.threads, ...companyCols })
      .from(t.threads)
      .leftJoin(t.companies, eq(t.threads.companyId, t.companies.id))
      .where(eq(t.threads.id, data.id));
    const { thread, companyName } = found(row, "That conversation");
    const messages = await db()
      .select()
      .from(t.messages)
      .where(eq(t.messages.threadId, data.id))
      .orderBy(asc(t.messages.sentAt));
    const mailbox = await gmail.connection();
    // Our own addresses, so a reply can copy everyone else who was on the last email.
    const mine = [mailbox?.email, mailbox?.from].filter((one): one is string => !!one);
    return { ...thread, companyName, messages, mine, claude: await claudeReady() };
  });

export const updateThread = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), unread: z.boolean().optional(), companyId: z.string().nullable().optional() }))
  .handler(async ({ data: { id: thread, ...values } }) => {
    if (Object.keys(values).length) await db().update(t.threads).set(values).where(eq(t.threads.id, thread));
  });

export const sendEmail = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({
      to: short,
      cc: z.array(short).max(10).optional(),
      subject: short,
      body: z.string().max(50_000),
      threadId: z.string().optional(),
      attachments: z
        .array(z.object({ name: z.string().max(200), type: z.string().max(100), data: z.string().max(21_000_000) }))
        .max(10)
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await profile();
    if (/\[[^\]]+\]/.test(data.body)) throw new Problem("There is still a note in [brackets] to fill in.");
    if (!data.threadId)
      for (const address of [data.to, ...(data.cc ?? [])])
        if (await gmail.isSuppressed(address))
          throw new Problem(`${address} asked not to be contacted, or it bounced.`);
    return {
      threadId: await gmail.send({
        ...data,
        fromName: me.sender,
        ...(data.threadId ? { threadId: data.threadId } : {}),
      } as Parameters<typeof gmail.send>[0]),
    };
  });

export const draftReply = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ threadId: z.string(), wishes: z.string().max(2000) }))
  .handler(async ({ data }) => {
    const [thread] = await db()
      .select({ name: t.companies.name })
      .from(t.threads)
      .leftJoin(t.companies, eq(t.threads.companyId, t.companies.id))
      .where(eq(t.threads.id, data.threadId));
    const rows = await db()
      .select()
      .from(t.messages)
      .where(eq(t.messages.threadId, data.threadId))
      .orderBy(desc(t.messages.sentAt))
      .limit(8);
    const conversation = rows
      .toReversed()
      .map((m) => `${m.direction === "out" ? "Us" : m.fromName || m.fromEmail}: ${m.body.slice(0, 4000)}`)
      .join("\n\n---\n\n");
    return (
      await writeReply({
        senderName: (await profile()).sender,
        client: thread?.name ?? "Unknown",
        conversation,
        wishes: data.wishes,
      })
    ).value;
  });

export const syncMail = createServerFn({ method: "POST" })
  .middleware([owner])
  .handler(() => gmail.sync());
/** Runs every few seconds while Studio is on screen, so a reply shows up soon after it arrives. */
export const checkMail = createServerFn({ method: "POST" })
  .middleware([owner])
  .handler(() => gmail.syncSoon());
export const importPastMail = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => gmail.importPast(data.id));

// ── Prototypes ───────────────────────────────────────────────────────────────────────────────────

export const listPrototypes = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() => prototypes.list());

export const getPrototype = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(id)
  .handler(async ({ data }) => {
    const d = db();
    const [[one], saved, versions, claude] = await Promise.all([
      prototypes.list(eq(t.prototypes.id, data.id)),
      prototypes.getPrototype(data.id),
      d
        .select({
          number: t.prototypeVersions.number,
          request: t.prototypeVersions.request,
          summary: t.prototypeVersions.summary,
          missing: t.prototypeVersions.missing,
          costCents: t.prototypeVersions.costCents,
          createdAt: t.prototypeVersions.createdAt,
        })
        .from(t.prototypeVersions)
        .where(eq(t.prototypeVersions.prototypeId, data.id))
        .orderBy(desc(t.prototypeVersions.number)),
      claudeReady(),
    ]);
    const [company] = await d
      .select({ description: t.companies.description, slug: t.companies.slug })
      .from(t.companies)
      .where(eq(t.companies.id, saved.companyId));
    const { buildingAt } = saved;
    return {
      ...found(one, "That prototype"),
      url: previewUrl(company?.slug ?? null, saved.token),
      working: isBuilding(buildingAt),
      description: company?.description ?? "",
      pagesRead: saved.study?.pages.length ?? null,
      idea: saved.study?.brief?.idea ?? saved.study?.concept ?? "",
      direction: DIRECTIONS.find((each) => each.key === saved.study?.brief?.direction)?.name ?? "",
      sitePages: saved.study?.brief?.pages ?? [],
      spent: saved.study?.spent ?? [],
      unfinished: saved.study?.unfinished ?? null,
      pictures: (saved.pictures ?? []).map(({ n, kind, alt, width, height, off }) => ({
        n,
        kind,
        alt,
        width,
        height,
        off: !!off,
      })),
      /** Set while a build waits for you to choose their photos. */
      held: saved.study?.held ?? null,
      photosChecked: saved.study?.photosChecked ?? null,
      judged: saved.study?.judged ?? {},
      /** The version the judges are looking at now, if any. */
      judging: isJudging(saved.study) ? saved.study!.judging!.version : null,
      judgeProblem: saved.study?.judgeProblem ?? null,
      versions,
      claude,
    };
  });

/** One version taken apart into what the real site is built from. */
export const getPack = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), version: z.number().int() }))
  .handler(async ({ data }) => {
    const d = db();
    const [saved] = await d.select().from(t.prototypes).where(eq(t.prototypes.id, data.id));
    const prototype = found(saved, "That prototype");
    const [version] = await d
      .select()
      .from(t.prototypeVersions)
      .where(and(eq(t.prototypeVersions.prototypeId, data.id), eq(t.prototypeVersions.number, data.version)));
    const [company] = await d
      .select({ name: t.companies.name })
      .from(t.companies)
      .where(eq(t.companies.id, prototype.companyId));
    const one = found(version, "That version");
    return packOf({
      html: one.html,
      name: company?.name ?? "",
      version: one.number,
      brief: prototype.study?.brief,
      pictures: prototype.pictures ?? [],
      missing: one.missing,
    });
  });

/** What a build has done so far, for a window that did not start it. Nothing when none is running. */
export const getStory = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ id: z.string() }))
  .handler(({ data }) => prototypes.storySoFar(data.id));

/** How a build is going, or how it ended once it is over. */
export const getBuildState = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const story = await prototypes.storySoFar(data.id);
    if (story) return { story };
    const [now] = await prototypes.list(eq(t.prototypes.id, data.id));
    const ended = found(now, "That prototype");
    return { story: null, newest: ended.newest, problem: ended.problem, held: !!ended.held };
  });

/** Opens a new prototype for a company, or for a lead, which becomes a company first. */
export const startPrototype = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.union([z.object({ companyId: z.string() }), z.object({ leadId: z.string() })]))
  .handler(async ({ data }) => {
    if (!(await claudeReady())) throw new Problem("Connect Claude in Settings to make prototypes.");
    if ("companyId" in data) return { id: await prototypes.start(data.companyId) };
    const companyId = await find.promote(data.leadId);
    const [existing] = await prototypes.list(eq(t.prototypes.companyId, companyId));
    return { id: existing?.id ?? (await prototypes.start(companyId)) };
  });

export const setPrototype = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.discriminatedUnion("action", [
      z.object({ id: z.string(), action: z.literal("share"), version: z.number().int().min(1) }),
      z.object({ id: z.string(), action: z.enum(["unshare", "extend", "delete"]) }),
    ]),
  )
  .handler(async ({ data }) => {
    if (data.action === "share") return prototypes.share(data.id, data.version);
    if (data.action === "delete") return prototypes.remove(data.id);
    await db()
      .update(t.prototypes)
      .set(data.action === "unshare" ? { sharedVersion: null } : { expiresAt: Date.now() + prototypes.LIFE })
      .where(eq(t.prototypes.id, data.id));
  });

/** Adds photos you found yourself to a prototype, read by the browser. */
export const addPhotos = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({
      id: z.string(),
      files: z
        .array(z.object({ name: z.string().max(200), data: z.string().max(11_000_000) }))
        .min(1)
        .max(12),
    }),
  )
  .handler(({ data }) => prototypes.addPhotos(data.id, data.files));

/** Says which of their photos may be used. Gives back the build that was waiting for the answer. */
export const choosePhotos = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string(), off: z.array(z.number().int()).max(200) }))
  .handler(({ data }) => prototypes.choosePhotos(data.id, data.off));

// ── Agreements and quotes ────────────────────────────────────────────────────────────────────────

const template = async () => (await readSetting<Template>("agreement")) ?? STARTER;

/** Everything the editor needs to fill in an agreement as you type. */
async function agreementParts(companyId: string) {
  const d = db();
  const [me, google, now, [row], [contact]] = await Promise.all([
    profile(),
    gmail.connection(),
    template(),
    d.select().from(t.companies).where(eq(t.companies.id, companyId)),
    d.select({ name: t.people.name }).from(t.people).where(eq(t.people.companyId, companyId)).limit(1),
  ]);
  const company = found(row, "That company");
  return {
    template: now,
    /** The price this company is being offered, which the agreement is filled in with. */
    terms: await offerFor(companyId),
    party: {
      studio: me.studio,
      studioAddress: me.address,
      studioEmail: google?.email ?? "",
      client: company.name,
      clientAddress: company.address ?? "",
      clientContact: contact?.name ?? "",
      version: now.version,
    },
  };
}

export const getAgreementParts = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ companyId: z.string() }))
  .handler(({ data }) => agreementParts(data.companyId));

const wording = z.string().trim().min(200, "This agreement is too short.").max(60_000);

/** Saves new standard wording. Agreements already sent keep the wording they went out with. */
export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ body: wording }))
  .handler(async ({ data }) => {
    const now = await template();
    if (data.body === now.body) return;
    const { unknown } = fillAgreement(data.body, valuesFor(BLANK, "managed"));
    if (unknown.length) throw new Problem(`There is no field called {{${unknown[0]}}}.`);
    const count = /^v(\d+)$/.exec(now.version)?.[1];
    await writeSetting("agreement", {
      body: data.body,
      version: `v${Number(count ?? 1) + 1}`,
      savedAt: Date.now(),
    } satisfies Template);
  });
const BLANK = {
  studio: "",
  studioAddress: "",
  studioEmail: "",
  client: "",
  clientAddress: "",
  clientContact: "",
  version: "",
};

const draftInput = z.object({ id: z.string().nullable(), companyId: z.string(), plan: z.string(), body: wording });

/** Keeps wording for one company without showing it to them. The fields stay fields until it is sent. */
export const saveAgreementDraft = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(draftInput)
  .handler(async ({ data }) => {
    if (!isPlan(data.plan)) throw new Problem("Choose a plan.");
    const { version } = await template();
    const values = { plan: data.plan, body: data.body, version };
    if (data.id) {
      const saved = await db()
        .update(t.agreements)
        .set(values)
        .where(
          and(
            eq(t.agreements.id, data.id),
            eq(t.agreements.companyId, data.companyId),
            eq(t.agreements.status, "draft"),
          ),
        )
        .returning({ id: t.agreements.id });
      if (!saved[0]) throw new Problem("This agreement was already sent, so it can no longer change.");
      return { id: saved[0].id };
    }
    const draftId = crypto.randomUUID();
    await db()
      .insert(t.agreements)
      .values({
        id: draftId,
        companyId: data.companyId,
        title: "Website service agreement",
        status: "draft",
        ...values,
      });
    return { id: draftId };
  });

export const deleteAgreementDraft = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(async ({ data }) => {
    await db()
      .delete(t.agreements)
      .where(and(eq(t.agreements.id, data.id), eq(t.agreements.status, "draft")));
  });

export const sendAgreement = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(draftInput.extend({ changesAccepted: z.boolean() }))
  .handler(async ({ data }) => {
    if (!isPlan(data.plan)) throw new Problem("Choose a plan.");
    const { template: standard, party, terms: offer } = await agreementParts(data.companyId);
    const changed = data.body !== standard.body.trim();
    if (changed && !data.changesAccepted)
      throw new Problem("This text differs from your standard wording. Confirm that you checked the changes.");
    const version = changed ? `${standard.version}, changed for this client` : standard.version;
    const { text, missing, unknown } = fillAgreement(data.body, valuesFor({ ...party, version }, offer));
    if (unknown.length) throw new Problem(`There is no field called {{${unknown[0]}}}.`);
    if (missing.length || /\[[^\]]+\]/.test(text))
      throw new Problem("Something in [brackets] still needs to be filled in.");
    const d = db();
    const agreementId = data.id ?? crypto.randomUUID();
    const sent = {
      companyId: data.companyId,
      title: "Website service agreement",
      plan: offer.plan,
      version,
      body: text,
      status: "sent",
      createdAt: Date.now(),
    };
    const withdrawOld = d
      .update(t.agreements)
      .set({ status: "withdrawn" })
      .where(and(eq(t.agreements.companyId, data.companyId), eq(t.agreements.status, "sent")));
    if (data.id) {
      const [draft] = await d
        .select({ id: t.agreements.id })
        .from(t.agreements)
        .where(and(eq(t.agreements.id, data.id), eq(t.agreements.status, "draft")));
      found(draft, "That draft");
      await d.batch([withdrawOld, d.update(t.agreements).set(sent).where(eq(t.agreements.id, data.id))]);
    } else await d.batch([withdrawOld, d.insert(t.agreements).values({ ...sent, id: agreementId })]);
    // What they sign is what they pay, whatever the price is changed to afterwards.
    await keepWith(agreementId, data.companyId, offer);
    await openPortal(data.companyId);
    await d
      .update(t.deals)
      .set({ stage: "proposal", updatedAt: Date.now() })
      .where(and(eq(t.deals.companyId, data.companyId), inArray(t.deals.stage, OPEN_STAGES)));
    await log(
      data.companyId,
      "agreement",
      "Agreement ready on the client page",
      `${termsOf(offer)}${changed ? ", with changes for this client" : ""}`,
    );
  });

/** The price for one company: what you offer now, what they signed, and what each agreement was sent with. */
export const getPrice = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ companyId: z.string() }))
  .handler(async ({ data }) => {
    const [offer, signed, byAgreement] = await Promise.all([
      offerFor(data.companyId),
      signedTerms(data.companyId),
      termsByAgreement(data.companyId),
    ]);
    return { offer, signed, byAgreement };
  });

export const savePrice = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({
      companyId: z.string(),
      plan: z.string(),
      price: cents.min(100, "The price needs to be at least $1."),
      yearly: z.boolean(),
      setup: cents,
      freeMonths: z.number().int().min(0).max(MOST_FREE_MONTHS),
      note: optional,
    }),
  )
  .handler(async ({ data }) => {
    const { companyId, plan, ...rest } = data;
    if (!isPlan(plan)) throw new Problem("Choose a plan.");
    const offer = { plan, ...rest };
    await saveOffer(companyId, offer);
    await log(companyId, "billing", "Price set", termsOf(offer));
  });

export const saveQuote = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({
      companyId: z.string(),
      title: short.min(1),
      scope: z.string().trim().max(5000),
      items: z
        .array(z.object({ label: short.min(1), cents: cents.min(1) }))
        .min(1)
        .max(20),
      /** They already said yes to you, so it does not wait for them on the client page. */
      agreed: z.boolean().default(false),
    }),
  )
  .handler(async ({ data }) => {
    const { agreed, ...quote } = data;
    await db()
      .insert(t.quotes)
      .values(
        agreed
          ? { ...quote, status: "accepted", acceptedBy: "them, directly with you", acceptedAt: Date.now() }
          : { ...quote, status: "sent" },
      );
    if (!agreed) await openPortal(data.companyId);
    await log(
      data.companyId,
      "quote",
      agreed ? `Extra work agreed: ${data.title}` : `Quote ready on the client page: ${data.title}`,
    );
  });

/**
 * Records an agreement signed away from the client page: on paper, or sent back by email. Their copy is kept when
 * you have one; otherwise a record is written saying who signed, when, and that you entered it.
 */
export const recordSigned = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({
      id: z.string(),
      name: z.string().trim().min(2).max(120),
      email: z.union([z.email().max(200), z.literal("")]),
      on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      file: z
        .object({ type: z.enum(["application/pdf", "image/jpeg", "image/png"]), data: z.string().max(14_000_000) })
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { env } = await import("cloudflare:workers");
    const { signedPdf } = await import("./agreements.server.ts");
    const { sha256 } = await import("./core.server.ts");
    const d = db();
    const [agreement] = await d
      .select()
      .from(t.agreements)
      .where(and(eq(t.agreements.id, data.id), eq(t.agreements.status, "sent")));
    if (!agreement) throw new Problem("Only an agreement that is waiting to be signed can be recorded as signed.");
    // Noon, so the day reads the same wherever it is looked at.
    const signedAt = Date.parse(`${data.on}T12:00:00Z`);
    if (!(signedAt <= Date.now() + 86_400_000)) throw new Problem("The signing date cannot be in the future.");
    const [company] = await d
      .select({ name: t.companies.name })
      .from(t.companies)
      .where(eq(t.companies.id, agreement.companyId));
    const me = await profile();
    const bodyHash = await sha256(agreement.body);
    const ending = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
    const fileKey = `agreements/${agreement.companyId}/${agreement.id}.${data.file ? ending[data.file.type] : "pdf"}`;
    const bytes = data.file
      ? new Uint8Array(Buffer.from(data.file.data, "base64"))
      : await signedPdf(agreement.body, [
          ["Signed for", company?.name ?? ""],
          ["Name", data.name],
          ...(data.email ? ([["Email", data.email]] as [string, string][]) : []),
          ["Signed on", data.on],
          ["How", `Signed away from the client page and recorded by ${me.sender}`],
          ["Recorded", new Date().toISOString()],
          ["Agreement version", agreement.version],
          ["Text fingerprint (SHA-256)", bodyHash],
        ]);
    await env.FILES.put(fileKey, bytes, { httpMetadata: { contentType: data.file?.type ?? "application/pdf" } });
    const signed = await d
      .update(t.agreements)
      .set({ status: "signed", signerName: data.name, signerEmail: data.email || null, signedAt, bodyHash, fileKey })
      .where(and(eq(t.agreements.id, data.id), eq(t.agreements.status, "sent")))
      .returning({ id: t.agreements.id });
    if (signed.length === 0) throw new Problem("This agreement was just signed or withdrawn. Reload the page.");
    await log(
      agreement.companyId,
      "agreement",
      `${data.name} signed the agreement`,
      `${agreement.version}. Recorded by hand${data.file ? ", with their signed copy" : ""}.`,
    );
  });

export const withdraw = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ table: z.enum(["quotes", "agreements"]), id: z.string() }))
  .handler(async ({ data }) => {
    const table = (data.table === "quotes" ? t.quotes : t.agreements) as typeof t.quotes;
    const rows = await db()
      .update(table)
      .set({ status: "withdrawn" })
      .where(and(eq(table.id, data.id), eq(table.status, "sent")))
      .returning({ companyId: table.companyId });
    if (rows[0])
      await log(
        rows[0].companyId,
        data.table === "quotes" ? "quote" : "agreement",
        data.table === "quotes" ? "Quote withdrawn" : "Agreement withdrawn",
      );
  });

/** Ends a deal and cleans up after it. See deals.close for what is taken back. */
export const closeDeal = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ companyId: z.string(), reason: z.string().trim().max(500) }))
  .handler(({ data }) => deals.close(data.companyId, data.reason));

export const reopenDeal = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ companyId: z.string() }))
  .handler(({ data }) => deals.reopen(data.companyId));

export const cancelSignedAgreement = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => deals.cancelSigned(data.id));

export const retryInvoice = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(async ({ data }) => ({ url: await invoiceQuote(data.id) }));

export const getMoney = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const d = db();
    const [subscriptions, quotes, invoices] = await Promise.all([
      d
        .select({
          id: t.companies.id,
          name: t.companies.name,
          plan: t.companies.plan,
          status: t.companies.subscriptionStatus,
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
  });

// ── Settings ─────────────────────────────────────────────────────────────────────────────────────

export const getSettings = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const [
      google,
      me,
      claude,
      pexels,
      pixabay,
      openverse,
      stripe,
      hook,
      googleId,
      turnstile,
      live,
      agreement,
      blocked,
    ] = await Promise.all([
      gmail.connection(),
      profile(),
      keys.shown("claude"),
      keys.shown("pexels"),
      keys.shown("pixabay"),
      keys.shown("openverse"),
      keys.shown("stripe"),
      keys.shown("stripeHook"),
      keys.shown("googleId"),
      keys.shown("turnstileSecret"),
      stripeLive(),
      template(),
      db()
        .select({ email: t.suppressions.email, reason: t.suppressions.reason, createdAt: t.suppressions.createdAt })
        .from(t.suppressions)
        .orderBy(desc(t.suppressions.createdAt))
        .limit(200),
    ]);
    return {
      profile: me,
      appUrl: APP_URL(),
      claude,
      pexels,
      pixabay,
      openverse: openverse && { ...openverse, state: (await openverseState()) ?? null },
      stripe: stripe && { ...stripe, live, hook: !!hook },
      googleKeys: googleId,
      turnstile,
      google: google
        ? { email: google.from ?? google.email, syncedAt: google.syncedAt ?? null, error: google.error ?? null }
        : null,
      blocked,
      agreement,
    };
  });

const secretText = z.string().trim().max(400);
export const connectService = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.discriminatedUnion("service", [
      z.object({ service: z.literal("claude"), key: secretText.min(1) }),
      z.object({ service: z.literal("pexels"), key: secretText.min(1) }),
      z.object({ service: z.literal("pixabay"), key: secretText.min(1) }),
      // The key may be left out to add a signing secret to the Stripe key already saved.
      z.object({ service: z.literal("stripe"), key: secretText, hook: secretText }),
      z.object({ service: z.literal("google"), id: secretText.min(1), secret: secretText.min(1) }),
      z.object({ service: z.literal("turnstile"), id: secretText.min(1), secret: secretText.min(1) }),
    ]),
  )
  .handler(async ({ data }): Promise<{ note: string }> => {
    if (data.service === "stripe") return keys.connectStripe(data.key, data.hook);
    if (data.service === "claude") await keys.connectClaude(data.key);
    else if (data.service === "pexels") await keys.connectLibrary("pexels", data.key, pexelsAccepts);
    else if (data.service === "pixabay") await keys.connectLibrary("pixabay", data.key, pixabayAccepts);
    else if (data.service === "turnstile") await keys.connectTurnstile(data.id, data.secret);
    else await keys.connectGoogle(data.id, data.secret);
    return { note: "" };
  });

/** Gets a free Openverse key in your name. Openverse emails a link to confirm the address. */
export const connectOpenverse = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ email: z.email() }))
  .handler(({ data }) => keys.connectOpenverse(data.email));

export const disconnectService = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({ service: z.enum(["claude", "stripe", "google", "turnstile", "pexels", "pixabay", "openverse"]) }),
  )
  .handler(({ data }) => keys.forget(data.service));

export const saveProfile = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z
      .object({
        studio: short.min(1),
        sender: short.min(1),
        address: short,
        about: z.string().trim().max(400),
        phone: z.string().trim().max(40),
        website: z.string().trim().max(100),
        dailyLimit: z.number().int().min(0).max(10),
      })
      .partial(),
  )
  .handler(async ({ data }) => writeSetting("profile", { ...(await profile()), ...data }));

export const blockEmail = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ email: z.email() }))
  .handler(({ data }) => gmail.suppress(data.email, "Blocked by you"));
export const disconnectGmail = createServerFn({ method: "POST" })
  .middleware([owner])
  .handler(() => writeSetting("google", null));

export const listSenders = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(() => gmail.senders());
export const setSender = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ email: z.email() }))
  .handler(({ data }) => gmail.sendFrom(data.email));
