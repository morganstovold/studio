import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { AuditResult } from "../lib/audit.ts";
import type { PictureInfo, Study } from "../lib/prototype.ts";

const id = () =>
  text()
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const created = () =>
  integer()
    .notNull()
    .$defaultFn(() => Date.now());
/** Always "main". Studio is one person's tool; the column is kept because removing it gains nothing. */
const workspace = () => text().notNull().default("main");

/** An organization: a lead we are talking to, or a client. */
export const companies = sqliteTable(
  "companies",
  {
    id: id(),
    workspaceId: workspace(),
    name: text().notNull(),
    /** What people call them day to day, when the full name is too long or too formal for an email. */
    knownAs: text(),
    kind: text().notNull().default("charity"),
    status: text().notNull().default("lead"),
    website: text(),
    phone: text(),
    email: text(),
    address: text(),
    city: text(),
    state: text(),
    ein: text(),
    category: text(),
    revenue: integer(),
    description: text(),
    introducedBy: text(),
    /** Who the first email greets. */
    contactName: text(),
    /**
     * Where winning them by cold outreach stands: queued (first email to send), contacted, replied or not_now
     * (set aside). Empty when that is not how they came: made by hand, an enquiry, a client.
     */
    outreach: text(),
    touches: integer().notNull().default(0),
    lastTouchAt: integer(),
    nextTouchAt: integer(),
    /** An outreach email Claude wrote, kept until it is sent. */
    draftSubject: text(),
    draftBody: text(),
    /** The name as it reads in Studio's own addresses. Given the first time the company is opened. */
    slug: text(),
    /** Unguessable address of the client's private page. Empty when it is switched off. */
    portalToken: text(),
    stripeCustomerId: text(),
    plan: text(),
    subscriptionId: text(),
    subscriptionStatus: text(),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [
    uniqueIndex("companies_portal").on(t.portalToken),
    uniqueIndex("companies_slug").on(t.slug),
    index("companies_ein").on(t.ein),
  ],
);

export const people = sqliteTable(
  "people",
  {
    id: id(),
    workspaceId: workspace(),
    name: text().notNull(),
    email: text(),
    phone: text(),
    title: text(),
    companyId: text().references(() => companies.id, { onDelete: "set null" }),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [index("people_company").on(t.companyId), index("people_email").on(t.email)],
);

export const deals = sqliteTable(
  "deals",
  {
    id: id(),
    workspaceId: workspace(),
    name: text().notNull(),
    companyId: text().references(() => companies.id, { onDelete: "cascade" }),
    stage: text().notNull().default("lead"),
    /** Cents a month. */
    monthly: integer().notNull().default(0),
    /** Cents, once. */
    setup: integer().notNull().default(0),
    nextStep: text(),
    nextStepAt: integer(),
    position: real().notNull().default(0),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [index("deals_company").on(t.companyId)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: id(),
    workspaceId: workspace(),
    title: text().notNull(),
    companyId: text().references(() => companies.id, { onDelete: "cascade" }),
    dueAt: integer(),
    doneAt: integer(),
    createdAt: created(),
  },
  (t) => [index("tasks_open").on(t.doneAt, t.dueAt)],
);

export const notes = sqliteTable(
  "notes",
  {
    id: id(),
    workspaceId: workspace(),
    companyId: text()
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    title: text().notNull().default(""),
    body: text().notNull().default(""),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [index("notes_company").on(t.companyId)],
);

/** One deploy of a client site, as the site builder's deploy job reported it. */
export interface SiteDeploy {
  stage: "preview" | "live";
  url: string;
  commit: string;
  pages: number;
  /** The lowest Lighthouse score of each kind across the site's pages. */
  scores: { performance: number; accessibility: number; bestPractices: number; seo: number };
  /** The job's page on GitHub. */
  run?: string | undefined;
  at: number;
}

export const sites = sqliteTable("sites", {
  id: id(),
  workspaceId: workspace(),
  name: text().notNull(),
  companyId: text().references(() => companies.id, { onDelete: "cascade" }),
  status: text().notNull().default("planning"),
  /** The name in <slug>.morgannstovold.com. */
  slug: text().unique(),
  domain: text(),
  repo: text(),
  /** While on, no automated job may touch the site. */
  byHand: integer({ mode: "boolean" }).notNull().default(false),
  /** While on, a link to this company's early design leads to the site's preview instead. Turned on by hand, once the preview has been looked at. */
  replacesDesign: integer({ mode: "boolean" }).notNull().default(false),
  brief: text(),
  notifyEmail: text(),
  submissionKey: text()
    .notNull()
    .unique()
    .$defaultFn(() => crypto.randomUUID().replaceAll("-", "")),
  /** The last deploy to each address, as the site builder reported it. Only its deploy job writes these. */
  previewDeploy: text({ mode: "json" }).$type<SiteDeploy>(),
  liveDeploy: text({ mode: "json" }).$type<SiteDeploy>(),
  /** The last look at the site's own domain, kept so pages show it at once and a schedule can watch it. */
  health: text({ mode: "json" }).$type<SiteHealth>(),
  /** When a live site stopped answering, until it answers again. */
  downSince: integer(),
  createdAt: created(),
  updatedAt: created(),
});

/** An early design of a new website, made to show an organization before it decides. */
export const prototypes = sqliteTable(
  "prototypes",
  {
    id: id(),
    workspaceId: workspace(),
    companyId: text()
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** The unguessable part of its address. It stays the same when the design changes. */
    token: text().notNull().unique(),
    /** The version anyone with the link sees. Empty until you approve one. */
    sharedVersion: integer(),
    /** What we read on their current website, so a change does not have to read it again. */
    study: text({ mode: "json" }).$type<Study>(),
    /** Their own pictures, copied to our storage. */
    pictures: text({ mode: "json" }).$type<PictureInfo[]>(),
    /** When the work now running began. */
    buildingAt: integer(),
    problem: text(),
    expiresAt: integer().notNull(),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [index("prototypes_company").on(t.companyId)],
);

export const prototypeVersions = sqliteTable(
  "prototype_versions",
  {
    id: id(),
    prototypeId: text()
      .notNull()
      .references(() => prototypes.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    html: text().notNull(),
    /** What we asked for. Empty for a first version without wishes. */
    request: text().notNull().default(""),
    summary: text().notNull().default(""),
    /** Facts the owner should supply. Never shown on the page. */
    missing: text({ mode: "json" }).$type<string[]>().notNull(),
    costCents: real().notNull().default(0),
    createdAt: created(),
  },
  (t) => [uniqueIndex("prototype_versions_number").on(t.prototypeId, t.number)],
);

export const changeRequests = sqliteTable("change_requests", {
  id: id(),
  workspaceId: workspace(),
  companyId: text()
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  title: text().notNull(),
  detail: text().notNull().default(""),
  /** small = included in the plan, quoted = needs a quote first. */
  size: text().notNull().default("small"),
  status: text().notNull().default("new"),
  source: text().notNull().default("manual"),
  threadId: text(),
  createdAt: created(),
  doneAt: integer(),
});

export const threads = sqliteTable(
  "threads",
  {
    /** Gmail's own thread id. */
    id: text().primaryKey(),
    workspaceId: workspace(),
    companyId: text().references(() => companies.id, { onDelete: "set null" }),
    subject: text().notNull().default(""),
    snippet: text().notNull().default(""),
    lastAt: integer().notNull(),
    lastDirection: text().notNull(),
    unread: integer({ mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("threads_company").on(t.companyId), index("threads_last").on(t.lastAt)],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text().primaryKey(),
    workspaceId: workspace(),
    threadId: text()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    direction: text().notNull(),
    fromName: text().notNull().default(""),
    fromEmail: text().notNull(),
    toEmails: text().notNull(),
    subject: text().notNull().default(""),
    body: text().notNull().default(""),
    /** The email's own Message-ID header, needed to reply inside the conversation. */
    messageIdHeader: text(),
    attachments: text({ mode: "json" }).$type<{ id: string; name: string; type: string; size: number }[]>().notNull(),
    sentAt: integer().notNull(),
  },
  (t) => [index("messages_thread").on(t.threadId)],
);

export const agreements = sqliteTable("agreements", {
  id: id(),
  workspaceId: workspace(),
  companyId: text()
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  title: text().notNull(),
  plan: text().notNull(),
  version: text().notNull(),
  /** Exactly what the client reads. Never changed once sent. */
  body: text().notNull(),
  status: text().notNull().default("draft"),
  signerName: text(),
  signerEmail: text(),
  signedAt: integer(),
  bodyHash: text(),
  fileKey: text(),
  createdAt: created(),
});

/**
 * The price agreed with one company. The row without an agreement is the one you are still free to change.
 * A row with an agreement is what that agreement was sent with, and is what Stripe charges.
 */
export const terms = sqliteTable("terms", {
  id: id(),
  workspaceId: workspace(),
  companyId: text()
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  agreementId: text()
    .unique()
    .references(() => agreements.id, { onDelete: "cascade" }),
  plan: text().notNull(),
  /** Cents for each month, or each year when yearly. */
  price: integer().notNull(),
  yearly: integer({ mode: "boolean" }).notNull().default(false),
  setup: integer().notNull(),
  freeMonths: integer().notNull().default(0),
  note: text(),
  createdAt: created(),
  updatedAt: created(),
});

export const quotes = sqliteTable("quotes", {
  id: id(),
  workspaceId: workspace(),
  companyId: text()
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  title: text().notNull(),
  scope: text().notNull().default(""),
  items: text({ mode: "json" }).$type<{ label: string; cents: number }[]>().notNull(),
  status: text().notNull().default("draft"),
  acceptedBy: text(),
  acceptedAt: integer(),
  stripeInvoiceId: text(),
  createdAt: created(),
});

/** A copy of Stripe's invoices. Stripe stays the source of truth. */
export const invoices = sqliteTable("invoices", {
  id: text().primaryKey(),
  workspaceId: workspace(),
  companyId: text().references(() => companies.id, { onDelete: "set null" }),
  number: text(),
  status: text().notNull(),
  cents: integer().notNull(),
  url: text(),
  createdAt: integer().notNull(),
});

/** Form messages from every client site. */
/** Where a problem with a live site lies, which decides who has to fix it. */
export type ProblemCause = "domain" | "dns" | "proxy" | "certificate" | "hosting" | "cloudflare" | "forward";

export interface SiteProblem {
  cause: ProblemCause;
  /** down: visitors cannot reach the site. issue: the site is up and something beside it is broken. */
  severity: "down" | "issue";
  /** One plain sentence with the evidence. */
  detail: string;
}

export interface SiteHealth {
  /** The `www` record: right, pointing somewhere else, or not there. */
  record: "right" | "other" | "none";
  pointsAt: string | null;
  /** The site answers at www with a certificate. */
  up: boolean;
  /** The address without www sends visitors to www. */
  forwards: boolean;
  /** The site has been deployed for this domain. */
  ready: boolean;
  /** Who runs the domain's DNS, by its nameservers. */
  provider: string | null;
  /** www has addresses but no visible CNAME: a proxy is switched on over the record. */
  hidden: boolean;
  at: number;
  /** Checks in a row that found something wrong with a live site. One miss is not an incident. */
  misses: number;
  /** What is wrong right now, when something is. */
  problem?: SiteProblem | null;
}

/** Every deploy of a site, from the moment it is asked for: the build history its page shows. */
export const siteDeploys = sqliteTable(
  "site_deploys",
  {
    id: id(),
    siteId: text()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    stage: text().$type<"preview" | "live">().notNull(),
    /** queued: asked for here, the job has not said it started. running, then passed or failed, as the job reports. */
    status: text().$type<"queued" | "running" | "passed" | "failed">().notNull(),
    /** Who asked: a button in Studio, or a push to the sites repository. */
    by: text().$type<"studio" | "push">().notNull().default("push"),
    url: text(),
    commit: text(),
    pages: integer(),
    scores: text({ mode: "json" }).$type<SiteDeploy["scores"]>(),
    /** The job's page on GitHub. */
    run: text(),
    startedAt: created(),
    endedAt: integer(),
  },
  (t) => [index("site_deploys_site").on(t.siteId, t.startedAt)],
);

/** Each time a live site had a problem, from the second failed look until it was right again. */
export const siteIncidents = sqliteTable(
  "site_incidents",
  {
    id: id(),
    siteId: text()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    cause: text().$type<ProblemCause>().notNull(),
    severity: text().$type<"down" | "issue">().notNull(),
    detail: text().notNull(),
    /** What Cloudflare's own status page said when it began, if it reported anything. */
    cloudflare: text(),
    startedAt: created(),
    endedAt: integer(),
  },
  (t) => [index("site_incidents_site").on(t.siteId, t.startedAt)],
);

export const submissions = sqliteTable(
  "submissions",
  {
    id: id(),
    workspaceId: workspace(),
    siteId: text()
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text().notNull().default(""),
    email: text().notNull().default(""),
    message: text().notNull().default(""),
    createdAt: created(),
  },
  (t) => [index("submissions_site").on(t.siteId, t.createdAt)],
);

/**
 * An enquiry from the form on the front page. Anyone can send one, so it waits here until the owner
 * adds it to the pipeline or marks it as junk. Nothing else is created before that.
 */
export const intakes = sqliteTable(
  "intakes",
  {
    id: id(),
    workspaceId: workspace(),
    business: text().notNull(),
    kind: text().notNull().default("business"),
    contact: text().notNull(),
    email: text().notNull(),
    phone: text(),
    city: text(),
    website: text(),
    wants: text().notNull(),
    dislikes: text(),
    /** How many photos they sent. The files are in storage under this row's id. */
    photos: integer().notNull().default(0),
    /** new, added or junk. */
    status: text().notNull().default("new"),
    /** The company it became, once added. */
    companyId: text().references(() => companies.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [index("intakes_status").on(t.status, t.createdAt), index("intakes_company").on(t.companyId)],
);

/** The timeline: one row for everything that happens to a company. */
export const events = sqliteTable(
  "events",
  {
    id: id(),
    workspaceId: workspace(),
    companyId: text().references(() => companies.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    title: text().notNull(),
    detail: text(),
    actor: text().notNull().default("You"),
    createdAt: created(),
  },
  (t) => [index("events_company").on(t.companyId, t.createdAt)],
);

/** Addresses that must never be contacted again. */
export const suppressions = sqliteTable(
  "suppressions",
  { workspaceId: workspace(), email: text().notNull(), reason: text().notNull(), createdAt: created() },
  (t) => [primaryKey({ columns: [t.workspaceId, t.email] })],
);

/** Organizations found by search. One becomes a company when we choose to contact it. */
export const prospects = sqliteTable(
  "prospects",
  {
    id: id(),
    workspaceId: workspace(),
    ein: text().unique(),
    name: text().notNull(),
    kind: text().notNull().default("charity"),
    address: text(),
    city: text(),
    state: text(),
    /** What a business does. Charities from the IRS use its code instead. */
    category: text(),
    /** Its id in the Overture Maps list of places. */
    placeId: text().unique(),
    /** The website without www. One website is one lead. */
    host: text().unique(),
    /** How sure the place list is that it exists, 0 to 1. */
    confidence: real(),
    /** Addresses in this town that share the website. */
    places: integer().notNull().default(1),
    /** Work that is most often one person, such as a barber. */
    solo: integer({ mode: "boolean" }).notNull().default(false),
    ntee: text(),
    revenue: integer(),
    assets: integer(),
    /** Year and month of the latest filing, as yyyymm. */
    filedThrough: integer(),
    website: text(),
    /** unknown, none (looked and found nothing) or found. */
    websiteStatus: text().notNull().default("unknown"),
    email: text(),
    phone: text(),
    contactName: text(),
    introducedBy: text(),
    audit: text({ mode: "json" }).$type<AuditResult>(),
    /** When the website was last looked at, whether or not that worked. */
    checkedAt: integer(),
    /** Why the last check did not work. */
    checkNote: text(),
    score: integer().notNull().default(0),
    /** good, unsure, small, large, modern or gone. See lib/score.ts. */
    fit: text().notNull().default("unsure"),
    /**
     * new, not_now (not a fit, or set aside in the lead finder) or company (it is a company now, and nothing is
     * left to do here). Outreach is kept on the company.
     */
    status: text().notNull().default("new"),
    companyId: text().references(() => companies.id, { onDelete: "set null" }),
    // No longer used: once a lead is a company, the company keeps the draft and the count of touches.
    draftSubject: text(),
    draftBody: text(),
    touches: integer().notNull().default(0),
    lastTouchAt: integer(),
    nextTouchAt: integer(),
    createdAt: created(),
  },
  (t) => [
    index("prospects_score").on(t.status, t.fit, t.score),
    index("prospects_city").on(t.city),
    index("prospects_revenue").on(t.revenue),
  ],
);

export const settings = sqliteTable(
  "settings",
  { workspaceId: workspace(), key: text().notNull(), value: text({ mode: "json" }).notNull() },
  (t) => [primaryKey({ columns: [t.workspaceId, t.key] })],
);
