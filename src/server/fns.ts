import { createServerFn } from "@tanstack/react-start";
import { and, asc, desc, eq, gt, inArray, isNull, like, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { fillAgreement, introTyped, STARTER, type Template, valuesFor } from "../lib/agreement.ts";
import { DAY, titleCase } from "../lib/format.ts";
import { dashUrl } from "../lib/hosts.ts";
import { nextStep } from "../lib/outreach.ts";
import { hostName } from "../lib/places.ts";
import { eachMonth, isIntro, isPlan, MOST_FREE_MONTHS, OPEN_STAGES, termsOf } from "../lib/plans.ts";
import * as ads from "./ads.server.ts";
import * as keys from "./connections.server.ts";
import { APP_URL, db, found, log, Problem, profile, readSetting, secretToken, writeSetting } from "./core.server.ts";
import * as deals from "./deals.server.ts";
import * as gmail from "./gmail.server.ts";
import { owner } from "./guard.ts";
import * as intake from "./intake.server.ts";
import * as places from "./places.server.ts";
import * as find from "./prospects.server.ts";
import * as records from "./records.server.ts";
import {
  cents,
  companyCols,
  companyPage,
  deployState,
  type LeadFilters,
  leadFilters,
  leadsWhere,
  moneyPage,
  nameCompanies,
  needsNextStep,
  optional,
  outreachDue,
  short,
  sitePage,
  type Table,
  TABLES,
  tableName,
  threadPage,
} from "./records.server.ts";
import {
  bareDomain,
  deployLog,
  domainState,
  cloudflareStatus,
  hostnameState,
  incidentHistory,
  startDeploy,
  visitors,
  removeDomain,
} from "./sites.server.ts";
import { cancelAds, invoiceQuote, stripeLive, taxYear } from "./stripe.server.ts";
import { keepWith, offerFor, payingNow, saveOffer, signedTerms, termsByAgreement } from "./terms.server.ts";

const id = z.object({ id: z.string().min(1) });

// ── Records: companies, people, deals, tasks, notes, sites, change requests ──────────────────────

export type { Table };

export const createRecord = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ table: tableName, values: z.record(z.string(), z.any()) }))
  .handler(({ data }) => records.createRecord(data.table, data.values));

export const updateRecord = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ table: tableName, id: z.string(), values: z.record(z.string(), z.any()) }))
  .handler(({ data }) => records.updateRecord(data.table, data.id, data.values));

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
      })
      .from(t.companies)
      .orderBy(sql`lower(coalesce(${t.companies.knownAs}, ${t.companies.name}))`);
    return rows.map(({ company, ...more }) => ({
      ...company,
      portalToken: undefined,
      ...more,
      // What to do next to win it, from where its outreach stands.
      next: nextStep(company),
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
  .handler(({ data }) => sitePage(data.id));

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

/** Takes a site off its own domain and back to a preview. */
export const removeSiteDomain = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60) }))
  .handler(({ data }) => removeDomain(data.id));

/** Removes entries from a company's activity: test runs and mistakes that would otherwise read as history. */
export const deleteEvents = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ ids: z.array(z.string().max(60)).min(1).max(200) }))
  .handler(async ({ data }) => {
    await db().delete(t.events).where(inArray(t.events.id, data.ids));
  });

/** Removes one message sent through a site's form. */
export const deleteMessage = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ id: z.string().max(60) }))
  .handler(async ({ data }) => {
    await db().delete(t.submissions).where(eq(t.submissions.id, data.id));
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
  .handler(({ data }) => companyPage(data.id));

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
        .where(needsNextStep(now))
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
        .where(outreachDue()),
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
      d.select(n).from(t.companies).where(outreachDue()),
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

export type { LeadFilters };
const PAGE = 50;

/** Runs a read again, twice at most, when the database was too busy to answer. */
async function again<T>(read: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await read();
    } catch (error) {
      if (tries === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (tries + 1)));
    }
  }
}

export const listProspects = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(leadFilters)
  .handler(async ({ data: f }) => {
    const p = t.prospects;
    const where = leadsWhere(f);
    // While websites are being graded the database is busy with writes, and now and then it turns a read away.
    // Asking once more a moment later gets the answer, so the list never shows that as an error.
    const [rows, [count], waiting, me, groups] = await again(() =>
      Promise.all([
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
      ]),
    );
    return {
      rows,
      total: count!.n,
      pages: Math.ceil(count!.n / PAGE),
      waiting,
      hidden: Object.fromEntries(groups.filter((g) => g.status === "new").map((g) => [g.fit, g.n])),
      cities: me.cities,
      state: me.state,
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

/** The towns around one, with how far, how many people and what a household there earns. */
export const townsNear = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(area.extend({ city: cityName, miles: z.number().min(1).max(60) }))
  .handler(({ data }) => places.nearby(titleCase(data.city), data.state, data.miles));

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
  .validator(id)
  .handler(({ data }) => find.audit(data.id));

// ── Outreach ─────────────────────────────────────────────────────────────────────────────────────

export const getQueue = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const d = db();
    const [due, waiting, sent, me, google] = await Promise.all([
      d
        .select()
        .from(t.companies)
        .where(outreachDue())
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
  .validator(id)
  .handler(({ data }) => find.draft(data.id));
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
  .handler(({ data }) => threadPage(data.id));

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
      /** The drafted reply this email was started from. It is thrown away once the email is out. */
      draftId: z.string().max(64).optional(),
      attachments: z
        .array(z.object({ name: z.string().max(200), type: z.string().max(100), data: z.string().max(21_000_000) }))
        .max(10)
        .optional(),
    }),
  )
  .handler(async ({ data: { draftId, ...data } }) => {
    const me = await profile();
    if (/\[[^\]]+\]/.test(data.body)) throw new Problem("There is still a note in [brackets] to fill in.");
    if (!data.threadId)
      for (const address of [data.to, ...(data.cc ?? [])])
        if (await gmail.isSuppressed(address))
          throw new Problem(`${address} asked not to be contacted, or it bounced.`);
    const threadId = await gmail.send({
      ...data,
      fromName: me.sender,
      ...(data.threadId ? { threadId: data.threadId } : {}),
    } as Parameters<typeof gmail.send>[0]);
    if (draftId) await records.dropDraft(draftId);
    return { threadId };
  });

/** Throws away a reply that was drafted for a conversation and is not wanted. */
export const discardDraft = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => records.dropDraft(data.id));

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
    if (isIntro(offer) && introTyped(data.body))
      throw new Problem(
        "This client has an introductory offer, and the text has no {{introductory offer}} field to say so. Add it to section 2.",
      );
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
      intro: z.boolean().default(false),
      note: optional,
    }),
  )
  .handler(async ({ data }) => {
    const { companyId, plan, ...rest } = data;
    if (!isPlan(plan)) throw new Problem("Choose a plan.");
    if (rest.intro && rest.freeMonths === 0) throw new Problem("An introductory offer needs at least one free month.");
    if (rest.intro && rest.yearly) throw new Problem("An introductory offer is billed each month, not each year.");
    // The offer waives the setup fee, and the agreement says so.
    const offer = { plan, ...rest, setup: rest.intro ? 0 : rest.setup };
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
  .handler(() => moneyPage());

// ── Settings ─────────────────────────────────────────────────────────────────────────────────────

export const getSettings = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const [google, me, stripe, hook, googleId, turnstile, live, agreement, blocked] = await Promise.all([
      gmail.connection(),
      profile(),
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
      // The key may be left out to add a signing secret to the Stripe key already saved.
      z.object({ service: z.literal("stripe"), key: secretText, hook: secretText }),
      z.object({ service: z.literal("google"), id: secretText.min(1), secret: secretText.min(1) }),
      z.object({ service: z.literal("turnstile"), id: secretText.min(1), secret: secretText.min(1) }),
    ]),
  )
  .handler(async ({ data }): Promise<{ note: string }> => {
    if (data.service === "stripe") return keys.connectStripe(data.key, data.hook);
    if (data.service === "turnstile") await keys.connectTurnstile(data.id, data.secret);
    else await keys.connectGoogle(data.id, data.secret);
    return { note: "" };
  });

export const disconnectService = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ service: z.enum(["stripe", "google", "turnstile"]) }))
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

// ── Advertising ──────────────────────────────────────────────────────────────────────────────────

const whole = z.number().int();
const companyId = z.object({ companyId: z.string().min(1) });

/** The company's advertising account, for a change that needs one to exist. */
async function adAccount(id: string): Promise<ads.Account> {
  const account = await ads.accountOf(id);
  if (!account) throw new Problem("Start the ads onboarding for this company first.");
  return account;
}

/** Sets the budget and fee, and puts the steps on the client's page. */
export const startAds = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    companyId.extend({ budget: whole.positive(), feePercent: z.number().min(0).max(100), feeMin: whole.min(0) }),
  )
  .handler(async ({ data: { companyId: id, ...terms } }) => {
    const [company] = await db().select({ id: t.companies.id }).from(t.companies).where(eq(t.companies.id, id));
    await ads.start(found(company, "That company"), terms);
  });

export const setAdAccountNumber = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId.extend({ number: z.string().min(1).max(40) }))
  .handler(async ({ data }) => ads.setExternal(await adAccount(data.companyId), data.number));

export const setAdCard = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId.extend({ last4: z.string().max(4), limit: whole.positive() }))
  .handler(async ({ data }) => ads.setCard(await adAccount(data.companyId), data.last4, data.limit));

export const confirmAdLimits = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId)
  .handler(async ({ data }) => ads.confirmCaps(await adAccount(data.companyId)));

/** Turns the ads on, the first time or after a pause. Refused while the money for them has not arrived. */
export const runAds = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId)
  .handler(async ({ data }) => ads.run(await adAccount(data.companyId)));

export const pauseAds = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId)
  .handler(async ({ data }) => ads.stop(await adAccount(data.companyId), "Paused by you.", "You"));

/** You paused the ads at Google after Studio asked you to. */
export const settleAdAlert = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId)
  .handler(async ({ data }) => ads.clearAlert(await adAccount(data.companyId)));

/** Ends the advertising: the ads stop and no further payment is taken. What is unspent is theirs to have back. */
export const endAds = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId)
  .handler(async ({ data }) => {
    const account = await adAccount(data.companyId);
    const [company] = await db().select().from(t.companies).where(eq(t.companies.id, data.companyId));
    // The payment stops first. If Stripe cannot be reached, nothing is marked as ended and it can be tried again.
    await cancelAds(found(company, "That company"), account);
    await ads.end(account);
  });

export const recordAdSpend = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId.extend({ date: z.string(), cents: whole.min(0) }))
  .handler(async ({ data }) => ads.recordSpend(await adAccount(data.companyId), data.date, data.cents));

export const addAdLine = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(companyId.extend({ kind: z.enum(["refund", "adjust"]), cents: whole, note: z.string().max(300) }))
  .handler(async ({ data }) => ads.addLine(await adAccount(data.companyId), data.kind, data.cents, data.note));

/** A year's figures for the tax return, read from Stripe and from the ad ledgers. */
export const getTax = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ year: z.number().int().min(2020).max(2100) }))
  .handler(async ({ data }) => taxYear(data.year));
