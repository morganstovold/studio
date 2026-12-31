import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { AuditResult } from "../lib/audit.ts";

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
    // No longer used: the outreach email is written fresh from Settings each time it is opened.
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
    /** When their free introductory months end, while they are in them and have not yet chosen to continue. */
    introEndsAt: integer(),
    /** Set when they add a card during free months: the day that card is first charged. */
    firstChargeAt: integer(),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [
    uniqueIndex("companies_portal").on(t.portalToken),
    uniqueIndex("companies_slug").on(t.slug),
    index("companies_ein").on(t.ein),
    // Finds the companies whose reminder to follow up has come due.
    index("companies_outreach").on(t.outreach, t.touches, t.nextTouchAt),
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
    /**
     * What this person may do on their company's client page once it asks for sign-in: an owner manages people and
     * billing as well as content, an editor writes posts and manages photos. Empty means they cannot sign in.
     */
    portalRole: text().$type<"owner" | "editor">(),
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

export const sites = sqliteTable(
  "sites",
  {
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
    /**
     * The blog, gallery, events and sponsors this site has, and the page each lives at, as its last deploy reported
     * them. Empty for a site that has none. The client page offers the editor only for what is here.
     */
    content: text({ mode: "json" }).$type<SiteContent>(),
    createdAt: created(),
    updatedAt: created(),
  },
  // A company's sites, oldest first: asked on its page and whenever a site is made for it.
  (t) => [index("sites_company").on(t.companyId, t.createdAt)],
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

/**
 * A reply written for a conversation and not sent. Your assistant leaves one here for you to read, change and send
 * yourself from the conversation. Nothing in Studio sends a draft by itself.
 */
export const mailDrafts = sqliteTable(
  "mail_drafts",
  {
    id: id(),
    threadId: text()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    body: text().notNull(),
    /** Who wrote it, as a name: "Jarvis". */
    by: text().notNull(),
    createdAt: created(),
  },
  (t) => [index("mail_drafts_thread").on(t.threadId, t.createdAt)],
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
  /** An introductory offer: the free months need no card and can be left at any time. */
  intro: integer({ mode: "boolean" }).notNull().default(false),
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
  /** What it came to before any discount. Empty on invoices kept before this was recorded. */
  fullCents: integer(),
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
    /** The place list's own, finer label for what the business does, such as roofing_service. */
    leaf: text(),
    /** The line of work the lead is filed under. See lib/trades.ts. */
    trade: text(),
    /** What a typical household in their town earns in a year, from the Census Bureau's survey. */
    areaIncome: integer(),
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
    // Finds the websites still waiting for a grade without reading every lead, best score first, so the next batch
    // comes out already in order. Asked after each grading batch.
    index("prospects_waiting").on(t.status, t.fit, t.checkedAt, t.score),
    // The leads a company came from, looked up on its page and when companies are listed.
    index("prospects_company").on(t.companyId),
    index("prospects_city").on(t.city),
    // A search of one city's leads, counted and listed best first, without reading every lead that is still new:
    // the lead finder's own list and the assistant's searches both ask this, the assistant many at a time.
    index("prospects_place").on(t.status, t.city, t.fit, t.score),
    index("prospects_revenue").on(t.revenue),
  ],
);

export const settings = sqliteTable(
  "settings",
  { workspaceId: workspace(), key: text().notNull(), value: text({ mode: "json" }).notNull() },
  (t) => [primaryKey({ columns: [t.workspaceId, t.key] })],
);

/** Where a site's posts, albums, events and sponsors are shown: the path of each list page, such as "/news/". */
export interface SiteContent {
  posts?: string;
  albums?: string;
  events?: string;
  sponsors?: string;
}

/** A picture a client uploaded, already resized. Its files are in the media bucket at <site>/<id>/<width>.webp. */
export interface Picture {
  id: string;
  width: number;
  height: number;
  alt: string;
  caption?: string;
  /** The widths that exist, smallest first. The last is the full size. */
  widths: number[];
}

/** A post or album body: the editor's own document. It is turned into HTML when shown or published. */
export interface Doc {
  type: "doc";
  content?: DocNode[];
}
/** What a part of the document may carry: plain values, lists and records of them, so it can be saved and sent as it is. */
export type DocValue = string | number | boolean | null | DocValue[] | { [key: string]: DocValue };
export type DocAttrs = { [key: string]: DocValue };
export interface DocNode {
  type: string;
  attrs?: DocAttrs;
  content?: DocNode[];
  text?: string;
  marks?: { type: string; attrs?: DocAttrs }[];
}

/** A six-digit code emailed to someone signing in to a client page. Kept as a fingerprint, used once. */
export const portalCodes = sqliteTable(
  "portal_codes",
  {
    id: id(),
    personId: text()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    codeHash: text().notNull(),
    tries: integer().notNull().default(0),
    expiresAt: integer().notNull(),
    usedAt: integer(),
    createdAt: created(),
  },
  (t) => [index("portal_codes_person").on(t.personId, t.createdAt)],
);

/** Someone signed in to a client page, on one browser. The cookie holds the secret; this holds its fingerprint. */
export const portalSessions = sqliteTable(
  "portal_sessions",
  {
    /** SHA-256 of the cookie's value. */
    id: text().primaryKey(),
    personId: text()
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    companyId: text()
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    agent: text(),
    createdAt: created(),
    lastAt: created(),
    expiresAt: integer().notNull(),
  },
  (t) => [index("portal_sessions_person").on(t.personId)],
);

/** What people did on a client page: who, what, and to which thing. The client sees this list too. */
export const activity = sqliteTable(
  "activity",
  {
    id: id(),
    companyId: text()
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    personId: text().references(() => people.id, { onDelete: "set null" }),
    /** Their name at the time, so the line still reads right after they leave. */
    who: text().notNull(),
    /** signin, post, album, event, sponsor, photos, people. */
    kind: text().notNull(),
    /** One plain sentence without the name: "published the post Spring tune-ups". */
    what: text().notNull(),
    createdAt: created(),
  },
  (t) => [index("activity_company").on(t.companyId, t.createdAt)],
);

const entry = {
  id: id(),
  companyId: text()
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  /** The site's folder name, which is how its pages ask for content. */
  site: text().notNull(),
  slug: text().notNull(),
  title: text().notNull().default(""),
  summary: text().notNull().default(""),
  doc: text({ mode: "json" }).$type<Doc>().notNull(),
  cover: text({ mode: "json" }).$type<Picture>(),
  /** When it first went on the site. Empty for a draft that never has. */
  publishedAt: integer(),
  /** When the copy on the site was last replaced. Later edits make this older than updatedAt. */
  liveAt: integer(),
  updatedBy: text(),
  createdAt: created(),
  updatedAt: created(),
};

/** A blog post as its editors see it: the draft. What visitors see is a copy in the content database. */
export const posts = sqliteTable("posts", { ...entry, author: text() }, (t) => [
  uniqueIndex("posts_slug").on(t.site, t.slug),
  index("posts_company").on(t.companyId, t.updatedAt),
]);

/** A set of photos: a gallery album, or a project with its details. */
export const albums = sqliteTable(
  "albums",
  {
    ...entry,
    town: text(),
    year: text(),
    kind: text(),
    position: integer().notNull().default(0),
    photos: text({ mode: "json" }).$type<Picture[]>().notNull().default([]),
  },
  (t) => [uniqueIndex("albums_slug").on(t.site, t.slug), index("albums_company").on(t.companyId, t.position)],
);

/**
 * Something with a day: a fundraiser, a class, an open house. It has a page of its own on the site. The days are
 * calendar days as text, "2027-08-27", with no time zone, so the day reads the same wherever it is read. (`events`
 * is already the timeline of a company, so this table has the longer name. On the site's database it is `events`.)
 */
export const siteEvents = sqliteTable(
  "site_events",
  {
    ...entry,
    /** The day it is on, or its first day. Empty while a draft has none yet. */
    startsOn: text(),
    /** Its last day, for one longer than a day. */
    endsOn: text(),
    /** The hours in their own words: "6pm to 8pm". */
    time: text(),
    place: text(),
    address: text(),
    /** Where to sign up or buy tickets, and the words on that button. Without words the site chooses them. */
    link: text(),
    linkLabel: text(),
  },
  (t) => [uniqueIndex("site_events_slug").on(t.site, t.slug), index("site_events_company").on(t.companyId, t.startsOn)],
);

/**
 * A business or family that backs the client, listed on the site's sponsors page. The title is its name and the
 * cover is its logo. It has no page of its own, so its document stays empty and its summary is not used.
 */
export const sponsors = sqliteTable(
  "sponsors",
  {
    ...entry,
    /** Its own website. */
    link: text(),
    /** The group it is listed under, in their own words: "Business", "Family", "Gold". */
    tier: text(),
    note: text(),
    position: integer().notNull().default(0),
  },
  (t) => [uniqueIndex("sponsors_slug").on(t.site, t.slug), index("sponsors_company").on(t.companyId, t.position)],
);

/** An earlier state of a post or album, kept so a mistake can be undone. One per publish, and one per editing sitting. */
export const versions = sqliteTable(
  "versions",
  {
    id: id(),
    /** "post", "album", "event" or "sponsor". */
    of: text().notNull(),
    entryId: text().notNull(),
    /** Everything that can be restored, as it was. */
    snapshot: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    /** Whether this state went on the site. */
    published: integer({ mode: "boolean" }).notNull().default(false),
    who: text().notNull(),
    createdAt: created(),
  },
  (t) => [index("versions_entry").on(t.entryId, t.createdAt)],
);

/** Every picture a client has uploaded, so it can be found again and removed with its company. */
export const media = sqliteTable(
  "media",
  {
    id: id(),
    companyId: text()
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    site: text().notNull(),
    name: text().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    widths: text({ mode: "json" }).$type<number[]>().notNull(),
    bytes: integer().notNull(),
    who: text().notNull(),
    createdAt: created(),
  },
  (t) => [index("media_company").on(t.companyId, t.createdAt)],
);

/**
 * A client's advertising with one service: the account there, and the terms they pay on. One row for each company
 * and service. The sums are in lib/ads.ts.
 */
export const adAccounts = sqliteTable(
  "ad_accounts",
  {
    id: id(),
    workspaceId: workspace(),
    companyId: text()
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** The service the ads run on. Google is the first. */
    provider: text().$type<"google">().notNull().default("google"),
    /** The client's account at the service, once one exists there. Google's is the ten-digit customer number. */
    externalId: text(),
    /**
     * setup: terms agreed, nothing running. active: ads are running. paused: stopped by you or because the paid
     * balance ran low. ended: the client stopped advertising.
     */
    status: text().$type<"setup" | "active" | "paused" | "ended">().notNull().default("setup"),
    /** Why the ads are paused, in words for the screen. Empty when they are not. */
    pausedWhy: text(),
    /** Cents spent on ads each month. */
    budget: integer().notNull(),
    /** Studio's fee as a share of the budget, and the least it comes to in a month, in cents. */
    feePercent: real().notNull(),
    feeMin: integer().notNull(),
    /** The last day the service's figures were read for, as 2026-12-24. */
    readThrough: text(),
    /** The time zone the service keeps this account's days in, so a day here is the same day there. */
    timeZone: text().notNull().default("America/Los_Angeles"),
    /** When the steps were put on the client's page. */
    offeredAt: integer(),
    /** Who agreed to the advertising terms, when, and the exact words they agreed to. Never changed afterwards. */
    agreedAt: integer(),
    agreedName: text(),
    agreedEmail: text(),
    agreedText: text(),
    /** Proof of who agreed: where from, with what browser, and a fingerprint of the words. */
    agreedIp: text(),
    agreedAgent: text(),
    agreedHash: text(),
    /** What the client wants advertised, in their own words. */
    brief: text({ mode: "json" }).$type<import("../lib/ads.ts").AdBrief>(),
    briefAt: integer(),
    /** The Stripe subscription that collects the budget and the fee each month, by bank debit. */
    subscriptionId: text(),
    subscriptionStatus: text(),
    /** When the first payment cleared. No ad runs before it. */
    fundedAt: integer(),
    /** The card at the service that pays for this client's ads: its last four digits and monthly limit in cents. */
    cardLast4: text(),
    cardLimit: integer(),
    /** When you confirmed the spending limits are set inside the service itself. */
    capsAt: integer(),
    launchedAt: integer(),
    /** The last time the service's figures were read and the balance judged. */
    checkedAt: integer(),
    /** When you were last asked to enter the spending by hand, so each lapse asks once. */
    remindedAt: integer(),
    /** Something that needs you now, in words: a pause that did not go through, a payment taken back. */
    alert: text(),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [uniqueIndex("ad_accounts_company").on(t.companyId, t.provider)],
);

/** Every cent of a client's ad money: paid ahead, spent, taken as a fee, given back or corrected. */
export const adLedger = sqliteTable(
  "ad_ledger",
  {
    id: id(),
    workspaceId: workspace(),
    accountId: text()
      .notNull()
      .references(() => adAccounts.id, { onDelete: "cascade" }),
    kind: text().$type<import("../lib/ads.ts").LedgerKind>().notNull(),
    cents: integer().notNull(),
    /** The day it counts for, as 2026-12-24. A day's spend is one line, rewritten if the service revises it. */
    date: text().notNull(),
    note: text(),
    /** The Stripe invoice a payment came from, so one payment is never counted twice. */
    invoiceId: text(),
    createdAt: created(),
  },
  (t) => [index("ad_ledger_account").on(t.accountId, t.date), uniqueIndex("ad_ledger_invoice").on(t.invoiceId)],
);

/** One day of a client's ads as the service reported it. Kept so a month can be shown without asking again. */
export const adDays = sqliteTable(
  "ad_days",
  {
    accountId: text()
      .notNull()
      .references(() => adAccounts.id, { onDelete: "cascade" }),
    date: text().notNull(),
    impressions: integer().notNull().default(0),
    clicks: integer().notNull().default(0),
    conversions: real().notNull().default(0),
    /** Cents. */
    spend: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.date] })],
);

// ── Photography: the photographers you contract, their shoots for clients, and what you pay out ──────────────────

/** How money left your hands. Cash is as recordable as any other way; what matters is that it is written down. */
export type PayMethod = "cash" | "venmo" | "zelle" | "paypal" | "check" | "card" | "bank" | "other";

/** A photographer you contract. They are not a client and never see Studio. */
export const photographers = sqliteTable("photographers", {
  id: id(),
  workspaceId: workspace(),
  name: text().notNull(),
  email: text(),
  phone: text(),
  /** Where they work, in a few words: "Benicia and Vallejo". */
  area: text(),
  /** Their portfolio or Instagram, to look at before booking. */
  portfolio: text(),
  /** trying: not yet proven on a job. trusted: you would send them alone. stopped: no longer used. */
  standing: text().$type<"trying" | "trusted" | "stopped">().notNull().default("trying"),
  /** How they like to be paid, and the name or number to pay. */
  payBy: text().$type<PayMethod>(),
  payTo: text(),
  /** What they charge, in their words. The agreed fee of each job is on the shoot. */
  rates: text(),
  /** The day they signed your contractor agreement, as 2027-01-14. Empty until they have. */
  agreedOn: text(),
  /** The day you received their W-9. Needed before a year's payments to them reach the 1099 threshold. */
  w9On: text(),
  notes: text(),
  createdAt: created(),
  updatedAt: created(),
});

export type ShootKind = "site" | "full" | "portraits" | "event" | "other";
export type ShootStatus = "planned" | "booked" | "shot" | "delivered" | "used" | "cancelled";

/**
 * One photo shoot for one client. It outlives both the company and the photographer, because what was paid for it
 * is a business record: removing either leaves the shoot and empties the link.
 */
export const shoots = sqliteTable(
  "shoots",
  {
    id: id(),
    workspaceId: workspace(),
    companyId: text().references(() => companies.id, { onDelete: "set null" }),
    photographerId: text().references(() => photographers.id, { onDelete: "set null" }),
    title: text().notNull(),
    kind: text().$type<ShootKind>().notNull().default("site"),
    status: text().$type<ShootStatus>().notNull().default("planned"),
    /** The day of the shoot, as 2027-01-14, and the time and place in plain words. */
    day: text(),
    time: text(),
    place: text(),
    /** The shot list: what to photograph, written for the photographer. */
    brief: text(),
    /** What you agreed to pay the photographer, and what the client pays you. Cents. */
    feeCents: integer().notNull().default(0),
    priceCents: integer().notNull().default(0),
    /** The quote the client's charge was put on, so it is billed like any other extra work. */
    quoteId: text().references(() => quotes.id, { onDelete: "set null" }),
    /** The day the photographer signed over the pictures of this shoot. The home page promises the client owns them. */
    releasedOn: text(),
    /** When the first photos arrived, and when the client was given the album. */
    deliveredAt: integer(),
    sharedAt: integer(),
    /** The photo shown for the shoot in lists. */
    coverId: text(),
    notes: text(),
    createdAt: created(),
    updatedAt: created(),
  },
  (t) => [index("shoots_company").on(t.companyId, t.createdAt), index("shoots_photographer").on(t.photographerId)],
);

/**
 * One delivered photo. The file as the photographer sent it is kept untouched in the private bucket at
 * shoots/<shoot>/<id>/original, beside smaller copies for screens at shoots/<shoot>/<id>/<width>.webp.
 */
export const shootPhotos = sqliteTable(
  "shoot_photos",
  {
    id: id(),
    shootId: text()
      .notNull()
      .references(() => shoots.id, { onDelete: "cascade" }),
    /** The file's name as delivered. */
    name: text().notNull(),
    type: text().notNull(),
    bytes: integer().notNull(),
    /** The file's CRC-32, taken as it arrived: it spots a photo sent twice, and lets an album download be streamed. */
    crc: integer().notNull(),
    /** As a person sees it, after any turn the camera noted. */
    width: integer().notNull(),
    height: integer().notNull(),
    /** The widths of the smaller copies that exist. */
    sizes: text({ mode: "json" }).$type<number[]>().notNull(),
    /** Your choice: pick means use it on the site, skip means never offer it to the builder. Empty is undecided. */
    pick: text().$type<"pick" | "skip">(),
    /** What it shows, in a sentence. Written by you or by the builder that looked at it. */
    shows: text(),
    /** The file it became on the site, once a build used it. */
    siteFile: text(),
    position: integer().notNull(),
    createdAt: created(),
  },
  (t) => [
    index("shoot_photos_shoot").on(t.shootId, t.position),
    uniqueIndex("shoot_photos_same").on(t.shootId, t.name, t.bytes, t.crc),
  ],
);

export type ExpenseKind =
  | "photography"
  | "contractor"
  | "software"
  | "hosting"
  | "advertising"
  | "equipment"
  | "travel"
  | "fees"
  | "other";

/**
 * Money the business paid out that Stripe and the ad ledgers know nothing of: a photographer paid in cash, a
 * subscription, a domain. Each line is one payment on one day. It is never removed with a company, a shoot or a
 * photographer, because the payment still happened.
 */
export const expenses = sqliteTable(
  "expenses",
  {
    id: id(),
    workspaceId: workspace(),
    /** The day it was paid, as 2027-01-14. */
    date: text().notNull(),
    cents: integer().notNull(),
    kind: text().$type<ExpenseKind>().notNull(),
    /** Who was paid, as a name. Kept as words so it still reads after a photographer's record is gone. */
    payee: text().notNull(),
    method: text().$type<PayMethod>().notNull(),
    /** What proves it: a Venmo or Zelle reference, a cheque number, "signed receipt". */
    reference: text(),
    note: text(),
    photographerId: text().references(() => photographers.id, { onDelete: "set null" }),
    shootId: text().references(() => shoots.id, { onDelete: "set null" }),
    companyId: text().references(() => companies.id, { onDelete: "set null" }),
    /** A photo or PDF of the receipt, in the private bucket at expenses/<id>/receipt, and its name as uploaded. */
    receiptName: text(),
    receiptType: text(),
    createdAt: created(),
  },
  (t) => [index("expenses_date").on(t.date), index("expenses_photographer").on(t.photographerId, t.date)],
);
