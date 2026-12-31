/**
 * The tools Morgan's assistant has in Studio. See mcp.server.ts for the address and its key.
 *
 * Each one reads through the same functions the screens use, or changes a record through the same function a
 * screen would, so the timeline reads the same whoever did it (the assistant is named there as Jarvis).
 *
 * What is never here: sending email, anything that moves money, deleting, the keys under Settings, and the secret
 * address of a client's page. Every record is built field by field below, so nothing is passed on by accident.
 *
 * What a client can see of a change made here: one thing only, the state of a change request, which their own page
 * lists. That tool is marked as one that cannot be taken back. Tasks, notes, a deal's stage and next step, and
 * drafted replies are Morgan's alone; no client page shows them.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, lte, ne, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { DAY, money, titleCase } from "../lib/format.ts";
import { nextStep } from "../lib/outreach.ts";
import { eachMonth, OPEN_STAGES, optionOf, STAGES, termsOf } from "../lib/plans.ts";
import { DASH_URL, db, found, log, Problem } from "./core.server.ts";
import { listIntakes } from "./intake.server.ts";
import {
  companyCols,
  companyPage,
  createRecord,
  deployState,
  leadFilters,
  leadsWhere,
  moneyPage,
  needsNextStep,
  saveDraft,
  sitePage,
  threadPage,
  updateRecord,
} from "./records.server.ts";
import { listShoots } from "./shoots.server.ts";
import { visitors } from "./sites.server.ts";

/** How the timeline names what the assistant did. */
const ACTOR = "Jarvis";
/** Studio is one person's tool, and that person keeps Pacific time: a task's day is a day there. */
const ZONE = "America/Los_Angeles";
/** How many of each kind `today` shows. */
const TOP = 5;
/** Invoices sent by hand are due in this many days. See `invoiceQuote` in stripe.server.ts. */
const DUE_DAYS = 14;

export interface Tool<In = never> {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodType<In>;
  /** Whether it changes anything. Reads say false, and the assistant runs those without asking. */
  readonly writes: boolean;
  /**
   * Whether it does something that cannot be taken back. Here that means one thing: somebody outside Studio sees
   * the result, and what a client has seen cannot be unseen. The assistant asks Morgan before it runs these.
   */
  readonly destructive?: boolean;
  /** Whether calling it twice with the same input leaves things as calling it once. Reads always do. */
  readonly repeatable?: boolean;
  readonly run: (input: In) => Promise<unknown>;
}
const tool = <In>(one: Tool<In>) => one as unknown as Tool;

// ── Small parts ──────────────────────────────────────────────────────────────────────────────────

/** Leaves out what is empty, so a record says only what it has. */
function tidy<T extends Record<string, unknown>>(record: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(record).filter(
      ([, value]) => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length),
    ),
  ) as Partial<T>;
}

const iso = (time: number | null | undefined) => (time ? new Date(time).toISOString() : undefined);
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** The day a moment falls on in Pacific time, as 2026-12-31. */
const dayOf = (time: number | null | undefined) => (time ? dayFormat.format(time) : undefined);
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", hourCycle: "h23" });
/** Midday in Pacific time on a day, which is how the screens keep a date so it never slips to its neighbour. */
function noonOn(date: string): number {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const utc = Date.UTC(year, month - 1, day, 12);
  return utc + (12 - Number(hourFormat.format(utc))) * 3_600_000;
}
const endOf = (date: string) => noonOn(date) + 12 * 3_600_000 - 1;

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Write the day as 2026-12-31")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number) as [number, number, number];
    const made = new Date(Date.UTC(year, month - 1, day));
    return made.getUTCFullYear() === year && made.getUTCMonth() === month - 1 && made.getUTCDate() === day;
  }, "That day does not exist");
const ref = z.string().trim().min(1).max(100);
const limit = z.number().int().min(1).max(100).default(20).describe("How many to return. 20 unless said, 100 at most.");
const count = { n: sql<number>`count(*)` };
const sum = (cents: number) => ({ amount: money(cents), cents });
const clip = (text: string, most: number) =>
  text.length > most ? { text: `${text.slice(0, most)}…`, cut: true as const } : { text, cut: undefined };

const page = {
  company: (key: string) => DASH_URL(`/companies/${key}`),
  thread: (id: string) => `${DASH_URL("/inbox")}?thread=${encodeURIComponent(id)}`,
  site: (id: string) => DASH_URL(`/sites/${id}`),
  shoot: (id: string) => DASH_URL(`/shoots/${id}`),
};

/** A company named by its id or by the readable name in its address. */
async function companyBy(key: string) {
  const [row] = await db()
    .select({ id: t.companies.id, name: t.companies.name, slug: t.companies.slug })
    .from(t.companies)
    .where(or(eq(t.companies.id, key), eq(t.companies.slug, key)));
  return found(row, "That company");
}

// ── How each record reads ────────────────────────────────────────────────────────────────────────

interface TaskRow {
  id: string;
  title: string;
  dueAt: number | null;
  doneAt: number | null;
  companyId: string | null;
  companyName?: string | null;
}
const taskOut = (r: TaskRow, now = Date.now()) =>
  tidy({
    id: r.id,
    url: DASH_URL("/tasks"),
    title: r.title,
    due: dayOf(r.dueAt),
    overdue: !r.doneAt && r.dueAt !== null && r.dueAt < noonOn(dayOf(now)!) - 12 * 3_600_000 ? true : undefined,
    done: r.doneAt ? iso(r.doneAt) : undefined,
    company: r.companyName,
    company_id: r.companyId,
  });

interface DealRow {
  id: string;
  name: string;
  companyId: string | null;
  companyName?: string | null;
  stage: string;
  monthly: number;
  setup: number;
  nextStep: string | null;
  nextStepAt: number | null;
  updatedAt: number;
}
const waitingOnStep = (r: DealRow, now: number) =>
  OPEN_STAGES.includes(r.stage) && (r.nextStepAt === null || r.nextStepAt < now || r.updatedAt < now - 14 * DAY);
const dealOut = (r: DealRow, now = Date.now()) =>
  tidy({
    id: r.id,
    url: DASH_URL("/deals"),
    name: r.name,
    company: r.companyName,
    company_id: r.companyId,
    stage: r.stage,
    stage_label: optionOf(STAGES, r.stage).label,
    next_step: r.nextStep,
    next_step_due: dayOf(r.nextStepAt),
    needs_next_step: waitingOnStep(r, now) ? true : undefined,
    monthly: money(r.monthly),
    monthly_cents: r.monthly,
    setup: money(r.setup),
    setup_cents: r.setup,
    updated: iso(r.updatedAt),
  });

interface ThreadRow {
  id: string;
  companyId: string | null;
  companyName?: string | null;
  subject: string;
  snippet: string;
  lastAt: number;
  lastDirection: string;
  unread: boolean;
}
const threadOut = (r: ThreadRow) =>
  tidy({
    id: r.id,
    url: page.thread(r.id),
    company: r.companyName,
    company_id: r.companyId,
    last_at: iso(r.lastAt),
    last_from: r.lastDirection === "in" ? "them" : "me",
    waiting_on_me: r.lastDirection === "in",
    unread: r.unread,
    untrusted_text: `Subject: ${r.subject || "No subject"}\n${r.snippet}`,
  });

type ChangeRow = Pick<
  typeof t.changeRequests.$inferSelect,
  "id" | "title" | "size" | "status" | "source" | "companyId" | "createdAt"
> & { detail?: string; doneAt?: number | null; threadId?: string | null; companyName?: string | null };
const changeOut = (r: ChangeRow) => {
  const detail = r.detail ? clip(r.detail, 4000) : undefined;
  // Morgan's own words when typed into Studio. Anything else was written by a client.
  const own = r.source === "manual";
  return tidy({
    id: r.id,
    url: DASH_URL("/changes"),
    title: r.title,
    state: r.status,
    size: r.size === "quoted" ? "needs a quote" : "included in the plan",
    source: r.source,
    company: r.companyName,
    company_id: r.companyId,
    conversation_id: r.threadId,
    created: iso(r.createdAt),
    done: iso(r.doneAt),
    detail: own ? detail?.text : undefined,
    untrusted_text: own ? undefined : detail?.text,
    cut: detail?.cut,
  });
};

type IntakeRow = typeof t.intakes.$inferSelect;
const intakeOut = (r: IntakeRow) =>
  tidy({
    id: r.id,
    url: DASH_URL("/intake"),
    business: r.business,
    kind: r.kind,
    contact: r.contact,
    email: r.email,
    phone: r.phone,
    city: r.city,
    website: r.website,
    photos: r.photos || undefined,
    state: r.status,
    company_id: r.companyId,
    received: iso(r.createdAt),
    untrusted_text: [`Wants: ${r.wants}`, r.dislikes && `Dislikes about their site now: ${r.dislikes}`]
      .filter(Boolean)
      .join("\n"),
  });

type ShootRow = Awaited<ReturnType<typeof listShoots>>[number];
const shootOut = (r: ShootRow) =>
  tidy({
    id: r.id,
    url: page.shoot(r.id),
    title: r.title,
    kind: r.kind,
    state: r.status,
    day: r.day,
    company: r.companyName,
    company_id: r.companyId,
    photographer: r.photographerName,
    photographer_fee: money(r.feeCents),
    photographer_fee_cents: r.feeCents,
    photographer_paid_cents: r.paid,
    client_price: money(r.priceCents),
    client_price_cents: r.priceCents,
    photos: r.photos,
    photos_picked: r.picked,
    shared_with_client: r.sharedAt ? true : undefined,
  });

type SiteRow = typeof t.sites.$inferSelect & { companyName?: string | null; building: number; lastFailed: number };
const troubled = (r: SiteRow) => !!r.lastFailed || !!r.downSince || !!r.health?.problem;
const siteOut = (r: SiteRow) =>
  tidy({
    id: r.id,
    url: page.site(r.id),
    name: r.name,
    company: r.companyName,
    company_id: r.companyId,
    state: r.status,
    domain: r.domain,
    preview_address: r.previewDeploy?.url,
    live_address: r.liveDeploy?.url,
    deploying: r.building > 0 ? true : undefined,
    last_deploy_failed: r.lastFailed ? true : undefined,
    down_since: iso(r.downSince),
    problem: r.health?.problem
      ? { cause: r.health.problem.cause, severity: r.health.problem.severity, detail: r.health.problem.detail }
      : undefined,
    worked_by_hand: r.byHand ? true : undefined,
    updated: iso(r.updatedAt),
  });

interface InvoiceRow {
  id: string;
  number: string | null;
  status: string;
  cents: number;
  createdAt: number;
  companyId: string | null;
  companyName?: string | null;
}
// Without Stripe's own address for the invoice: that is a page where it can be paid.
const invoiceOut = (r: InvoiceRow) =>
  tidy({
    id: r.id,
    url: r.companyId ? `${page.company(r.companyId)}?tab=billing` : DASH_URL("/money"),
    number: r.number,
    state: r.status,
    ...sum(r.cents),
    company: r.companyName,
    company_id: r.companyId,
    created: iso(r.createdAt),
    due: r.status === "open" ? dayOf(r.createdAt + DUE_DAYS * DAY) : undefined,
  });

/** Lines the timeline wrote in Studio's own words. On any other line, the detail is what somebody outside wrote. */
const OWN_ACTORS = new Set(["You", "Studio", "Stripe", "Site builder", "Domain check", ACTOR]);
const eventOut = (r: typeof t.events.$inferSelect) =>
  tidy({
    id: r.id,
    at: iso(r.createdAt),
    kind: r.kind,
    title: r.title,
    by: r.actor,
    detail: OWN_ACTORS.has(r.actor) ? r.detail : undefined,
    untrusted_text: OWN_ACTORS.has(r.actor) ? undefined : r.detail,
  });

// ── Where the money stands ───────────────────────────────────────────────────────────────────────

/** The Money page's own sums, and what is late or coming up. */
function moneyNow(m: Awaited<ReturnType<typeof moneyPage>>, now: number, days: number) {
  const active = m.subscriptions.filter((s) => s.status === "active" || s.status === "trialing");
  // A client in free introductory months pays nothing yet, and may never.
  const free = (s: { introEndsAt: number | null; firstChargeAt: number | null }) =>
    !!s.introEndsAt || (!!s.firstChargeAt && s.firstChargeAt > now);
  const paidSince = (since: number) => m.invoices.filter((i) => i.status === "paid" && i.createdAt > since);
  const total = (list: readonly { cents: number }[]) => ({
    ...sum(list.reduce((all, one) => all + one.cents, 0)),
    count: list.length,
  });
  const open = m.invoices.filter((i) => i.status === "open");
  const late = open.filter((i) => i.createdAt + DUE_DAYS * DAY < now);
  const failing = m.subscriptions.filter((s) => s.status === "past_due" || s.status === "unpaid");
  const soon = now + DUE_DAYS * DAY;
  const upcoming = [
    ...open
      .filter((i) => i.createdAt + DUE_DAYS * DAY >= now)
      .map((i) => ({
        what: "invoice due",
        on: dayOf(i.createdAt + DUE_DAYS * DAY)!,
        ...sum(i.cents),
        company: i.companyName,
        company_id: i.companyId,
        invoice_id: i.id,
      })),
    ...m.subscriptions
      .filter((s) => s.firstChargeAt && s.firstChargeAt > now && s.firstChargeAt <= soon)
      .map((s) => ({
        what: "first charge on their card",
        on: dayOf(s.firstChargeAt)!,
        ...(s.pays ? sum(s.pays.price) : {}),
        company: s.name,
        company_id: s.id,
      })),
    ...m.subscriptions
      .filter((s) => s.introEndsAt && !s.firstChargeAt && s.introEndsAt > now && s.introEndsAt <= soon)
      .map((s) => ({
        what: "free months end, and they have not added a card",
        on: dayOf(s.introEndsAt)!,
        company: s.name,
        company_id: s.id,
      })),
  ].toSorted((a, b) => a.on.localeCompare(b.on));
  return {
    monthly_income: sum(active.reduce((all, s) => all + (s.pays && !free(s) ? eachMonth(s.pays) : 0), 0)),
    paying_clients: active.filter((s) => !free(s)).length,
    paid_in_period: { days, ...total(paidSince(now - days * DAY)) },
    paid_last_7_days: total(paidSince(now - 7 * DAY)),
    waiting_to_be_paid: total(open),
    overdue: {
      ...total(late),
      invoices: late.map(invoiceOut),
      failed_payments: failing.map((s) => ({
        company: s.name,
        company_id: s.id,
        url: `${page.company(s.id)}?tab=billing`,
        state: s.status === "unpaid" ? "unpaid" : "payment failed",
        plan: s.pays ? termsOf(s.pays) : undefined,
      })),
    },
    due_soon: { within_days: DUE_DAYS, count: upcoming.length, items: upcoming },
    stripe_connected: m.stripe,
  };
}

// ── Reads ────────────────────────────────────────────────────────────────────────────────────────

const taskCols = {
  id: t.tasks.id,
  title: t.tasks.title,
  companyId: t.tasks.companyId,
  dueAt: t.tasks.dueAt,
  doneAt: t.tasks.doneAt,
  createdAt: t.tasks.createdAt,
  ...companyCols,
};
const tasksFrom = () =>
  db().select(taskCols).from(t.tasks).leftJoin(t.companies, eq(t.tasks.companyId, t.companies.id));
const dueBy = (end: number) => and(isNull(t.tasks.doneAt), lte(t.tasks.dueAt, end))!;

const dealCols = {
  id: t.deals.id,
  name: t.deals.name,
  companyId: t.deals.companyId,
  stage: t.deals.stage,
  monthly: t.deals.monthly,
  setup: t.deals.setup,
  nextStep: t.deals.nextStep,
  nextStepAt: t.deals.nextStepAt,
  updatedAt: t.deals.updatedAt,
  ...companyCols,
};
const dealsFrom = () =>
  db().select(dealCols).from(t.deals).leftJoin(t.companies, eq(t.deals.companyId, t.companies.id));

const threadsFrom = () =>
  db()
    .select({ thread: t.threads, ...companyCols })
    .from(t.threads)
    .leftJoin(t.companies, eq(t.threads.companyId, t.companies.id));

const changesFrom = () =>
  db()
    .select({ change: t.changeRequests, ...companyCols })
    .from(t.changeRequests)
    .innerJoin(t.companies, eq(t.changeRequests.companyId, t.companies.id));

const sitesAll = () =>
  db()
    .select({ site: t.sites, ...companyCols, ...deployState })
    .from(t.sites)
    .leftJoin(t.companies, eq(t.sites.companyId, t.companies.id))
    .orderBy(desc(t.sites.updatedAt))
    .then((rows) => rows.map(({ site, ...more }): SiteRow => ({ ...site, ...more })));
/** Sites visitors cannot reach first, then other problems, then failed deploys. */
const worst = (a: SiteRow, b: SiteRow) =>
  Number(!!b.downSince) - Number(!!a.downSince) ||
  Number(!!b.health?.problem) - Number(!!a.health?.problem) ||
  b.lastFailed - a.lastFailed;

const some = <T>(rows: readonly T[], total: number) => ({ count: total, top: rows });

const today = tool({
  name: "today",
  title: "What needs Morgan today",
  description:
    "The morning look across Studio: tasks due today or overdue, new enquiries from the front page, conversations waiting on Morgan's reply, deals that need a next step, open change requests, photo shoots in the next 7 days, sites with a failed deploy or a domain problem, and money (paid in the last 7 days, overdue, due soon). Each part gives a count and its first few records, most urgent first. Use the list tools for the rest.",
  input: z.strictObject({}),
  writes: false,
  async run() {
    const d = db();
    const now = Date.now();
    const day = dayOf(now)!;
    const end = endOf(day);
    const week = dayOf(now + 7 * DAY)!;
    const waiting = eq(t.threads.lastDirection, "in");
    const openChange = ne(t.changeRequests.status, "done");
    const fresh = eq(t.intakes.status, "new");
    const [
      tasks,
      [taskCount],
      enquiries,
      [enquiryCount],
      threads,
      [threadCount],
      deals,
      [dealCount],
      changes,
      [changeCount],
      shoots,
      sites,
      m,
    ] = await Promise.all([
      tasksFrom().where(dueBy(end)).orderBy(asc(t.tasks.dueAt)).limit(TOP),
      d.select(count).from(t.tasks).where(dueBy(end)),
      d.select().from(t.intakes).where(fresh).orderBy(desc(t.intakes.createdAt)).limit(TOP),
      d.select(count).from(t.intakes).where(fresh),
      threadsFrom().where(waiting).orderBy(desc(t.threads.lastAt)).limit(TOP),
      d.select(count).from(t.threads).where(waiting),
      dealsFrom().where(needsNextStep(now)).orderBy(asc(t.deals.updatedAt)).limit(TOP),
      d.select(count).from(t.deals).where(needsNextStep(now)),
      changesFrom().where(openChange).orderBy(asc(t.changeRequests.createdAt)).limit(TOP),
      d.select(count).from(t.changeRequests).where(openChange),
      listShoots(),
      sitesAll(),
      moneyPage(),
    ]);
    const soon = shoots
      .filter((s) => s.status !== "cancelled" && s.day && s.day >= day && s.day <= week)
      .toSorted((a, b) => a.day!.localeCompare(b.day!));
    const bad = sites.filter(troubled).toSorted(worst);
    const figures = moneyNow(m, now, 7);
    return {
      day,
      url: DASH_URL("/"),
      tasks_due: some(
        tasks.map((r) => taskOut(r, now)),
        taskCount!.n,
      ),
      new_enquiries: some(enquiries.map(intakeOut), enquiryCount!.n),
      conversations_waiting_on_me: some(
        threads.map(({ thread, ...more }) => threadOut({ ...thread, ...more })),
        threadCount!.n,
      ),
      deals_needing_next_step: some(
        deals.map((r) => dealOut(r, now)),
        dealCount!.n,
      ),
      open_change_requests: some(
        changes.map(({ change, ...more }) => changeOut({ ...change, ...more })),
        changeCount!.n,
      ),
      shoots_next_7_days: some(soon.slice(0, TOP).map(shootOut), soon.length),
      site_problems: some(bad.slice(0, TOP).map(siteOut), bad.length),
      money: {
        url: DASH_URL("/money"),
        paid_last_7_days: figures.paid_last_7_days,
        overdue: {
          amount: figures.overdue.amount,
          cents: figures.overdue.cents,
          count: figures.overdue.count + figures.overdue.failed_payments.length,
          invoices: figures.overdue.invoices.slice(0, TOP),
          failed_payments: figures.overdue.failed_payments.slice(0, TOP),
        },
        due_soon: { ...figures.due_soon, items: figures.due_soon.items.slice(0, TOP) },
      },
    };
  },
});

const tasksList = tool({
  name: "tasks_list",
  title: "List tasks",
  description:
    "Morgan's tasks. `open` is everything not done, the soonest due first and undated ones last. `due` is what is due today or overdue. `done` is what was finished, the latest first.",
  input: z.strictObject({
    filter: z.enum(["open", "due", "done"]).default("open"),
    company_id: ref.optional().describe("Only the tasks of this company."),
    limit,
  }),
  writes: false,
  async run(input) {
    const now = Date.now();
    const company = input.company_id ? eq(t.tasks.companyId, (await companyBy(input.company_id)).id) : undefined;
    const where = and(
      company,
      input.filter === "done"
        ? isNotNull(t.tasks.doneAt)
        : input.filter === "due"
          ? dueBy(endOf(dayOf(now)!))
          : isNull(t.tasks.doneAt),
    );
    const order: SQL[] =
      input.filter === "done"
        ? [desc(t.tasks.doneAt)]
        : [sql`${t.tasks.dueAt} is null`, asc(t.tasks.dueAt), desc(t.tasks.createdAt)];
    const [rows, [total]] = await Promise.all([
      tasksFrom()
        .where(where)
        .orderBy(...order)
        .limit(input.limit),
      db().select(count).from(t.tasks).where(where),
    ]);
    return { total: total!.n, items: rows.map((r) => taskOut(r, now)) };
  },
});

const companyLine = (c: typeof t.companies.$inferSelect) =>
  tidy({
    id: c.id,
    url: page.company(c.slug ?? c.id),
    name: c.name,
    known_as: c.knownAs,
    kind: c.kind,
    status: c.status,
    city: c.city,
    website: c.website,
    phone: c.phone,
    email: c.email,
    contact_name: c.contactName,
    next: nextStep(c)?.label,
    plan: c.plan,
    subscription: c.subscriptionStatus,
  });

const companiesSearch = tool({
  name: "companies_search",
  title: "Find a company by name",
  description:
    "Companies (leads being won, clients, past clients) whose name or everyday name contains the words given, the most recently changed first. Use the `id` with `companies_get` for the whole record.",
  input: z.strictObject({
    query: z.string().trim().min(1).max(100).describe("Part of the company's name."),
    status: z.enum(["lead", "client", "past"]).optional(),
    limit,
  }),
  writes: false,
  async run(input) {
    const q = `%${input.query.replace(/[%_]/g, "")}%`;
    const where = and(
      or(like(t.companies.name, q), like(t.companies.knownAs, q)),
      input.status ? eq(t.companies.status, input.status) : undefined,
    );
    const [rows, [total]] = await Promise.all([
      db().select().from(t.companies).where(where).orderBy(desc(t.companies.updatedAt)).limit(input.limit),
      db().select(count).from(t.companies).where(where),
    ]);
    return { total: total!.n, items: rows.map(companyLine) };
  },
});

const companiesGet = tool({
  name: "companies_get",
  title: "One company",
  description:
    "Everything about one company: its details, where it stands on the way to a live site, people, deals, open tasks, sites, open change requests, latest conversations, notes and invoices, and its recent timeline, newest first.",
  input: z.strictObject({
    id: ref.describe("The company's id, or the readable name in its Studio address."),
    timeline_limit: z.number().int().min(1).max(100).default(20).describe("How many timeline lines. 20 unless said."),
  }),
  writes: false,
  async run(input) {
    const p = await companyPage(input.id);
    const c = p.company;
    const now = Date.now();
    const name = { companyName: c.name };
    return {
      ...companyLine({ ...c, portalToken: null }),
      address: c.address ?? undefined,
      state: c.state ?? undefined,
      category: c.category ?? undefined,
      description: c.description ?? undefined,
      introduced_by: c.introducedBy ?? undefined,
      stage: p.stage,
      free_months_end: dayOf(c.introEndsAt),
      first_charge: dayOf(c.firstChargeAt),
      people: p.people.map((one) =>
        tidy({
          id: one.id,
          name: one.name,
          title: one.title,
          email: one.email,
          phone: one.phone,
          client_page_role: one.portalRole,
        }),
      ),
      deals: p.deals.map((r) => dealOut({ ...r, ...name }, now)),
      open_tasks: p.tasks.filter((r) => !r.doneAt).map((r) => taskOut({ ...r, ...name }, now)),
      sites: p.sites.map((r) => siteOut({ ...r, ...name })),
      open_change_requests: p.changes.filter((r) => r.status !== "done").map((r) => changeOut({ ...r, ...name })),
      conversations: p.threads.slice(0, TOP).map((r) => threadOut({ ...r, ...name })),
      notes: p.notes.slice(0, TOP).map((note) => {
        const body = clip(note.body, 2000);
        // The note Studio writes from an enquiry holds the enquirer's own words.
        const theirs = note.title === "Enquiry from the front page";
        return tidy({
          id: note.id,
          title: note.title,
          updated: iso(note.updatedAt),
          text: theirs ? undefined : body.text,
          untrusted_text: theirs ? body.text : undefined,
          cut: body.cut,
        });
      }),
      invoices: p.invoices.slice(0, TOP).map((r) => invoiceOut({ ...r, ...name })),
      timeline: p.events.slice(0, input.timeline_limit).map(eventOut),
    };
  },
});

const leadsSearch = tool({
  name: "leads_search",
  title: "Search the lead finder",
  description:
    "Organizations found by search that are not companies yet, the best graded first, as the lead finder lists them. `grade` is how good a fit the lead is (`best` is worth a look: graded well, or not graded yet). `website: dated` keeps only leads whose site loads and looks dated.",
  input: z.strictObject({
    text: z.string().trim().max(100).optional().describe("Part of the lead's name."),
    city: z.string().trim().min(1).max(80).optional(),
    grade: z
      .enum(["best", "weak", "unsure", "modern", "none", "small", "large", "gone", "quiet", "doubt", "any"])
      .default("best"),
    website: z.enum(["any", "dated", "none", "unknown"]).default("any"),
    kind: z.enum(["any", "charity", "business"]).default("any"),
    status: z
      .enum(["new", "not_now", "company"])
      .default("new")
      .describe("new: still a lead. not_now: set aside. company: it became a company."),
    limit,
  }),
  writes: false,
  async run(input) {
    const p = t.prospects;
    const city = input.city ? [...new Set([input.city, titleCase(input.city), input.city.toUpperCase()])] : [];
    const where = leadsWhere(
      leadFilters.parse({
        text: input.text ?? "",
        cities: city,
        fit: input.grade,
        website: input.website,
        kind: input.kind,
        status: input.status,
      }),
    );
    const [rows, [total]] = await Promise.all([
      db()
        .select()
        .from(p)
        .where(where)
        .orderBy(desc(sql`${p.fit} = 'good'`), desc(p.score), asc(p.name))
        .limit(input.limit),
      db().select(count).from(p).where(where),
    ]);
    return {
      total: total!.n,
      items: rows.map((r) =>
        tidy({
          id: r.id,
          url: DASH_URL("/leads"),
          name: r.name,
          kind: r.kind,
          city: r.city,
          state: r.state,
          trade: r.trade,
          category: r.category,
          website: r.website,
          website_status: r.websiteStatus,
          grade: r.fit,
          score: r.score,
          dated: r.audit?.dated ? { points: r.audit.dated.points, signs: r.audit.dated.signs } : undefined,
          may_be_someone_elses_site: r.audit?.doubt,
          phone: r.phone,
          email: r.email,
          contact_name: r.contactName,
          status: r.status,
          company_id: r.companyId,
          graded: iso(r.checkedAt),
        }),
      ),
    };
  },
});

const stage = z.enum(STAGES.map((s) => s.value) as [string, ...string[]]);

const dealsList = tool({
  name: "deals_list",
  title: "List deals",
  description: `Deals on the board. \`open\` is every deal still being won; or name one stage (${STAGES.map((s) => `${s.value}: ${s.label}`).join(", ")}). Deals that need a next step come first (none set, its date gone by, or nothing moved in two weeks), then the soonest next step.`,
  input: z.strictObject({ stage: z.enum(["open", "all", ...STAGES.map((s) => s.value)]).default("open"), limit }),
  writes: false,
  async run(input) {
    const now = Date.now();
    const rows = await dealsFrom().where(
      input.stage === "all"
        ? undefined
        : input.stage === "open"
          ? inArray(t.deals.stage, OPEN_STAGES)
          : eq(t.deals.stage, input.stage),
    );
    const sorted = rows.toSorted(
      (a, b) =>
        Number(waitingOnStep(b, now)) - Number(waitingOnStep(a, now)) ||
        (a.nextStepAt ?? Infinity) - (b.nextStepAt ?? Infinity) ||
        b.updatedAt - a.updatedAt,
    );
    return { total: rows.length, items: sorted.slice(0, input.limit).map((r) => dealOut(r, now)) };
  },
});

const inboxList = tool({
  name: "inbox_list",
  title: "List conversations",
  description:
    "Email conversations with people in Studio, the latest first. `waiting_on_me` is what the inbox calls Needs a reply: the last email came from them. `waiting_on_them`: Morgan wrote last. `unfiled`: not under a company yet. Use `inbox_get` for the messages.",
  input: z.strictObject({
    filter: z.enum(["all", "waiting_on_me", "unread", "waiting_on_them", "unfiled"]).default("all"),
    company_id: ref.optional().describe("Only this company's conversations."),
    limit,
  }),
  writes: false,
  async run(input) {
    const where = and(
      input.company_id ? eq(t.threads.companyId, (await companyBy(input.company_id)).id) : undefined,
      input.filter === "waiting_on_me"
        ? eq(t.threads.lastDirection, "in")
        : input.filter === "waiting_on_them"
          ? eq(t.threads.lastDirection, "out")
          : input.filter === "unread"
            ? eq(t.threads.unread, true)
            : input.filter === "unfiled"
              ? isNull(t.threads.companyId)
              : undefined,
    );
    const [rows, [total]] = await Promise.all([
      threadsFrom().where(where).orderBy(desc(t.threads.lastAt)).limit(input.limit),
      db().select(count).from(t.threads).where(where),
    ]);
    return { total: total!.n, items: rows.map(({ thread, ...more }) => threadOut({ ...thread, ...more })) };
  },
});

const inboxGet = tool({
  name: "inbox_get",
  title: "One conversation",
  description:
    "One email conversation: its latest messages in the order they were sent, who a reply would go to, and any replies already drafted for it and not yet sent. Reading it here does not mark it as read in Studio.",
  input: z.strictObject({
    id: ref.describe("The conversation's id, from `inbox_list`."),
    limit: z.number().int().min(1).max(100).default(20).describe("How many of the latest messages. 20 unless said."),
  }),
  writes: false,
  async run(input) {
    const p = await threadPage(input.id);
    const incoming = p.messages.findLast((m) => m.direction === "in");
    return {
      ...threadOut(p),
      reply_goes_to: incoming?.fromEmail ?? p.messages.at(-1)?.toEmails.split(",")[0]?.trim(),
      total_messages: p.messages.length,
      messages: p.messages.slice(-input.limit).map((m) => {
        const body = clip(m.body, 8000);
        const mine = m.direction === "out";
        return tidy({
          id: m.id,
          from: mine ? "me" : m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail,
          to: m.toEmails,
          sent: iso(m.sentAt),
          attachments: m.attachments.map((a) => ({ name: a.name, type: a.type, bytes: a.size })),
          text: mine ? body.text : undefined,
          untrusted_text: mine ? undefined : `Subject: ${m.subject}\n\n${body.text}`,
          cut: body.cut,
        });
      }),
      drafts: p.drafts.map((draft) => ({
        id: draft.id,
        by: draft.by,
        created: iso(draft.createdAt),
        text: draft.body,
      })),
    };
  },
});

const moneySummary = tool({
  name: "money_summary",
  title: "Where the money stands",
  description: `Money in and out. Monthly income from plans; what was paid in the period and in the last 7 days; invoices waiting to be paid; what is overdue (invoices open longer than ${DUE_DAYS} days, and plans whose payment failed); what is due soon (open invoices, first charges and free months ending in the next ${DUE_DAYS} days); quotes waiting on a client; and the expenses written down in the period.`,
  input: z.strictObject({
    days: z.number().int().min(1).max(366).default(30).describe("How far back the period goes. 30 unless said."),
  }),
  writes: false,
  async run(input) {
    const now = Date.now();
    const from = dayOf(now - input.days * DAY)!;
    const [m, spent] = await Promise.all([
      moneyPage(),
      db()
        .select()
        .from(t.expenses)
        .where(gte(t.expenses.date, from))
        .orderBy(desc(t.expenses.date), desc(t.expenses.createdAt)),
    ]);
    const kinds: Record<string, number> = {};
    for (const one of spent) kinds[one.kind] = (kinds[one.kind] ?? 0) + one.cents;
    const asked = m.quotes.filter((q) => q.status === "sent");
    const quoted = (q: (typeof asked)[number]) => q.items.reduce((all, item) => all + item.cents, 0);
    return {
      url: DASH_URL("/money"),
      ...moneyNow(m, now, input.days),
      quotes_waiting_on_client: {
        ...sum(asked.reduce((all, q) => all + quoted(q), 0)),
        count: asked.length,
        items: asked.slice(0, TOP).map((q) => ({
          id: q.id,
          url: `${page.company(q.companyId)}?tab=billing`,
          title: q.title,
          ...sum(quoted(q)),
          company: q.companyName,
          company_id: q.companyId,
          created: iso(q.createdAt),
        })),
      },
      expenses_in_period: {
        days: input.days,
        ...sum(spent.reduce((all, one) => all + one.cents, 0)),
        count: spent.length,
        by_kind: Object.fromEntries(Object.entries(kinds).map(([kind, cents]) => [kind, sum(cents)])),
        latest: spent.slice(0, TOP).map((one) =>
          tidy({
            id: one.id,
            url: DASH_URL("/money"),
            date: one.date,
            ...sum(one.cents),
            kind: one.kind,
            payee: one.payee,
            paid_by: one.method,
            note: one.note,
          }),
        ),
      },
    };
  },
});

const siteState = z.enum(["planning", "building", "review", "live", "paused"]);

const sitesList = tool({
  name: "sites_list",
  title: "List client sites",
  description:
    "The sites Studio builds and looks after, with where each is served, whether a deploy is running or the last one failed, and any problem with its domain. Sites with a problem come first, then the most recently changed.",
  input: z.strictObject({
    state: siteState.optional(),
    problems_only: z
      .boolean()
      .default(false)
      .describe("Only sites that are down, have a domain problem, or whose last deploy failed."),
    limit,
  }),
  writes: false,
  async run(input) {
    const rows = (await sitesAll())
      .filter((r) => (!input.state || r.status === input.state) && (!input.problems_only || troubled(r)))
      .toSorted(worst);
    return { total: rows.length, items: rows.slice(0, input.limit).map(siteOut) };
  },
});

const sitesGet = tool({
  name: "sites_get",
  title: "One client site",
  description:
    "One site: its latest deploys and how they went, what the last look at its domain found, its recent problems, the latest messages sent through its form, and how many people visited its preview and live addresses.",
  input: z.strictObject({
    id: ref.describe("The site's id, from `sites_list`."),
    visitor_days: z.number().int().min(1).max(90).default(7).describe("Days of visitors to count. 7 unless said."),
  }),
  writes: false,
  async run(input) {
    const p = await sitePage(input.id);
    const s = p.site;
    const [state] = await db().select(deployState).from(t.sites).where(eq(t.sites.id, s.id));
    const seen = async (host: string | null | undefined | false) => {
      if (!host) return undefined;
      try {
        const v = await visitors(host, input.visitor_days);
        return {
          address: host,
          views: v.byDay.reduce((all, one) => all + one.views, 0),
          visits: v.byDay.reduce((all, one) => all + one.visits, 0),
          top_pages: v.byPage.slice(0, TOP).map((one) => ({ page: one.key, views: one.views })),
          top_sources: v.byReferer.slice(0, TOP).map((one) => ({ from: one.key || "direct", views: one.views })),
        };
      } catch (error) {
        if (!(error instanceof Problem)) throw error;
        return { address: host, not_read: error.message };
      }
    };
    const [preview, live] = await Promise.all([
      seen(s.slug && `${s.slug}.morgannstovold.com`),
      seen(s.domain && s.liveDeploy && `www.${s.domain}`),
    ]);
    const h = s.health;
    return {
      ...siteOut({
        ...s,
        companyName: p.companyName,
        building: state?.building ?? 0,
        lastFailed: state?.lastFailed ?? 0,
      }),
      form_email: s.notifyEmail ?? undefined,
      content_pages: s.content ?? undefined,
      deploys: p.deploys.slice(0, TOP).map((one) =>
        tidy({
          id: one.id,
          to: one.stage,
          state: one.status,
          asked_by: one.by,
          started: iso(one.startedAt),
          ended: iso(one.endedAt),
          address: one.url,
          commit: one.commit?.slice(0, 7),
          pages: one.pages,
          lowest_scores: one.scores,
          job: one.run,
        }),
      ),
      domain: s.domain
        ? tidy({
            name: s.domain,
            checked: iso(h?.at),
            www_record: h?.record,
            points_at: h?.pointsAt,
            answering: h?.up,
            bare_domain_forwards: h?.forwards,
            deployed_for_it: h?.ready,
            dns_provider: h?.provider,
            problem: h?.problem ?? undefined,
          })
        : undefined,
      problems_last_year: p.incidents.slice(0, TOP).map((one) =>
        tidy({
          id: one.id,
          cause: one.cause,
          severity: one.severity,
          detail: one.detail,
          started: iso(one.startedAt),
          ended: iso(one.endedAt),
        }),
      ),
      form_messages: {
        count: p.messages.length,
        latest: p.messages.slice(0, TOP).map((one) => {
          const body = clip(one.message, 4000);
          return tidy({
            id: one.id,
            received: iso(one.createdAt),
            from: one.name,
            email: one.email,
            untrusted_text: body.text,
            cut: body.cut,
          });
        }),
      },
      visitors: { days: input.visitor_days, preview, live },
    };
  },
});

const changeState = z.enum(["new", "working", "done"]);
/** What the client's own page calls each state. See CHANGE_STATUS in routes/portal.$token.tsx. */
const CLIENT_WORD = { new: "Received", working: "In progress", done: "Done" } as const;

const changesList = tool({
  name: "changes_list",
  title: "List change requests",
  description:
    "What clients have asked to have changed on their sites. `open` is everything not done, the longest waiting first; `new`, `working` and `done` name one state (done ones the latest first).",
  input: z.strictObject({
    state: z.enum(["open", "all", ...changeState.options]).default("open"),
    company_id: ref.optional().describe("Only this company's requests."),
    limit,
  }),
  writes: false,
  async run(input) {
    const where = and(
      input.company_id ? eq(t.changeRequests.companyId, (await companyBy(input.company_id)).id) : undefined,
      input.state === "all"
        ? undefined
        : input.state === "open"
          ? ne(t.changeRequests.status, "done")
          : eq(t.changeRequests.status, input.state),
    );
    const waiting = input.state === "open" || input.state === "new" || input.state === "working";
    const [rows, [total]] = await Promise.all([
      changesFrom()
        .where(where)
        .orderBy(waiting ? asc(t.changeRequests.createdAt) : desc(t.changeRequests.createdAt))
        .limit(input.limit),
      db().select(count).from(t.changeRequests).where(where),
    ]);
    return { total: total!.n, items: rows.map(({ change, ...more }) => changeOut({ ...change, ...more })) };
  },
});

const shootsList = tool({
  name: "shoots_list",
  title: "List photo shoots",
  description:
    "Photo shoots for clients. `upcoming` is every shoot from today on, the soonest first, then ones with no day yet. `past` is the latest first.",
  input: z.strictObject({
    when: z.enum(["upcoming", "past", "all"]).default("upcoming"),
    state: z.enum(["planned", "booked", "shot", "delivered", "used", "cancelled"]).optional(),
    company_id: ref.optional().describe("Only this company's shoots."),
    limit,
  }),
  writes: false,
  async run(input) {
    const day = dayOf(Date.now())!;
    const all = await listShoots(input.company_id ? { companyId: (await companyBy(input.company_id)).id } : {});
    const rows = all
      .filter((s) => !input.state || s.status === input.state)
      .filter((s) =>
        input.when === "all"
          ? true
          : input.when === "past"
            ? !!s.day && s.day < day
            : s.status !== "cancelled" && (!s.day || s.day >= day),
      );
    // The dashboard lists the latest day first. What is coming up reads better the other way round.
    const sorted =
      input.when === "upcoming" ? rows.toSorted((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999")) : rows;
    return { total: rows.length, items: sorted.slice(0, input.limit).map(shootOut) };
  },
});

const intakeList = tool({
  name: "intake_list",
  title: "List enquiries",
  description:
    "Enquiries sent through the form on Morgan's front page, the latest first. `new` ones wait for Morgan to add them to the pipeline or mark them as junk; `added` ones became a company.",
  input: z.strictObject({ state: z.enum(["new", "added", "junk", "all"]).default("new"), limit }),
  writes: false,
  async run(input) {
    const rows = (await listIntakes()).filter((r) => input.state === "all" || r.status === input.state);
    return { total: rows.length, items: rows.slice(0, input.limit).map(intakeOut) };
  },
});

// ── Changes ──────────────────────────────────────────────────────────────────────────────────────

const taskBy = async (id: string) => found((await tasksFrom().where(eq(t.tasks.id, id)))[0], "That task");

const tasksCreate = tool({
  name: "tasks_create",
  title: "Add a task",
  description:
    "Adds a task to Morgan's list, with a day it is due and a company it belongs to when given. It shows on the company's timeline as added by Jarvis.",
  input: z.strictObject({
    title: z.string().trim().min(1).max(500),
    due: date.optional().describe("The day it is due, as 2026-12-31."),
    company_id: ref.optional().describe("The company it is about: its id or readable name."),
  }),
  writes: true,
  async run(input) {
    const company = input.company_id ? await companyBy(input.company_id) : undefined;
    const { id } = await createRecord(
      "tasks",
      {
        title: input.title,
        ...(input.due ? { dueAt: noonOn(input.due) } : {}),
        ...(company ? { companyId: company.id } : {}),
      },
      ACTOR,
    );
    return taskOut(await taskBy(id));
  },
});

const tasksUpdate = tool({
  name: "tasks_update",
  title: "Change a task",
  description:
    "Changes a task's title or due day, or marks it done or not done. Give only what should change. Marking it not done puts it back on the list.",
  input: z.strictObject({
    id: ref.describe("The task's id."),
    title: z.string().trim().min(1).max(500).optional(),
    due: date.nullable().optional().describe("The new day, as 2026-12-31, or null for no day."),
    done: z.boolean().optional(),
  }),
  writes: true,
  repeatable: true,
  async run(input) {
    const before = await taskBy(input.id);
    const values = {
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.due === undefined ? {} : { dueAt: input.due ? noonOn(input.due) : null }),
      // Done twice keeps the moment it was first done.
      ...(input.done === undefined || input.done === !!before.doneAt ? {} : { doneAt: input.done ? Date.now() : null }),
    };
    if (input.title === undefined && input.due === undefined && input.done === undefined)
      throw new Problem("Say what to change: the title, the due day, or whether it is done.");
    await updateRecord("tasks", input.id, values, ACTOR);
    return taskOut(await taskBy(input.id));
  },
});

const companiesAddNote = tool({
  name: "companies_add_note",
  title: "Add a note to a company",
  description:
    "Writes a note on a company's page, for Morgan's eyes only: the client never sees it. It adds a new note and leaves the others as they are.",
  input: z.strictObject({
    company_id: ref.describe("The company's id or readable name."),
    text: z.string().trim().min(1).max(50_000),
    title: z.string().trim().max(500).default("").describe("A few words to head the note. May be left out."),
  }),
  writes: true,
  async run(input) {
    const company = await companyBy(input.company_id);
    const { id } = await createRecord("notes", { companyId: company.id, title: input.title, body: input.text }, ACTOR);
    return tidy({
      id,
      url: page.company(company.slug ?? company.id),
      company: company.name,
      company_id: company.id,
      title: input.title,
      text: input.text,
    });
  },
});

const dealsUpdate = tool({
  name: "deals_update",
  title: "Change a deal",
  description: `Moves a deal to another stage, or sets its next step and the day that step is due. Give only what should change. A stage move is noted on the company's timeline, and can be moved back. Stages: ${STAGES.map((s) => `${s.value} (${s.label})`).join(", ")}.`,
  input: z.strictObject({
    id: ref.describe("The deal's id, from `deals_list`."),
    stage: stage.optional(),
    next_step: z.string().trim().max(500).nullable().optional().describe("What happens next, or null for none."),
    next_step_due: date.nullable().optional().describe("The day the next step is due, or null for no day."),
  }),
  writes: true,
  repeatable: true,
  async run(input) {
    const one = async () => found((await dealsFrom().where(eq(t.deals.id, input.id)))[0], "That deal");
    await one();
    if (input.stage === undefined && input.next_step === undefined && input.next_step_due === undefined)
      throw new Problem("Say what to change: the stage, the next step, or the day it is due.");
    await updateRecord(
      "deals",
      input.id,
      {
        ...(input.stage === undefined ? {} : { stage: input.stage }),
        ...(input.next_step === undefined ? {} : { nextStep: input.next_step }),
        ...(input.next_step_due === undefined
          ? {}
          : { nextStepAt: input.next_step_due ? noonOn(input.next_step_due) : null }),
      },
      ACTOR,
    );
    return dealOut(await one());
  },
});

const changeBy = async (id: string) =>
  found((await changesFrom().where(eq(t.changeRequests.id, id)))[0], "That change request");

const changesAddNote = tool({
  name: "changes_add_note",
  title: "Add a note to a change request",
  description:
    "Adds a note under what is already written on a change request, with the day and Jarvis's name. Only Morgan sees it: the client's page shows a request's title and state, never its detail. It does not change the request's state; `changes_set_state` does that.",
  input: z.strictObject({
    id: ref.describe("The change request's id, from `changes_list`."),
    note: z.string().trim().min(1).max(4000).describe("Words to add under the request's detail."),
  }),
  writes: true,
  async run(input) {
    const before = await changeBy(input.id);
    const { detail } = before.change;
    await updateRecord(
      "changeRequests",
      input.id,
      { detail: `${detail}${detail ? "\n\n" : ""}Note from ${ACTOR}, ${dayOf(Date.now())}: ${input.note}` },
      ACTOR,
    );
    const { change, ...more } = await changeBy(input.id);
    return changeOut({ ...change, ...more });
  },
});

const changesSetState = tool({
  name: "changes_set_state",
  title: "Set a change request's state",
  description:
    "Sets a change request to new, working or done. THE CLIENT SEES THIS: their own page lists every request with its state, as Received, In progress or Done, and it changes there at once. Setting it back later does not undo what they have already seen, so only say `done` when the change really is on their site.",
  input: z.strictObject({
    id: ref.describe("The change request's id, from `changes_list`."),
    state: changeState,
  }),
  writes: true,
  destructive: true,
  repeatable: true,
  async run(input) {
    const before = await changeBy(input.id);
    if (input.state !== before.change.status)
      await updateRecord("changeRequests", input.id, { status: input.state }, ACTOR);
    const { change, ...more } = await changeBy(input.id);
    return { ...changeOut({ ...change, ...more }), client_sees: CLIENT_WORD[input.state] };
  },
});

const inboxCreateDraft = tool({
  name: "inbox_create_draft",
  title: "Draft a reply",
  description:
    "Leaves a reply in an email conversation for Morgan to read. It is not sent, and nothing in Studio will send it: it waits above the reply box in that conversation, where Morgan can use it, change it and send it, or discard it. Write only the reply itself, as plain text, without a subject or quoted history.",
  input: z.strictObject({
    conversation_id: ref.describe("The conversation's id, from `inbox_list`."),
    text: z.string().trim().min(1).max(50_000).describe("The reply, as plain text."),
  }),
  writes: true,
  async run(input) {
    const draft = await saveDraft(input.conversation_id, input.text, ACTOR);
    const [thread] = await db().select().from(t.threads).where(eq(t.threads.id, draft.threadId));
    if (thread?.companyId)
      await log(thread.companyId, "draft", `Reply drafted: ${thread.subject || "No subject"}`, null, ACTOR);
    return {
      id: draft.id,
      url: page.thread(draft.threadId),
      conversation_id: draft.threadId,
      sent: false,
      created: iso(draft.createdAt),
      text: draft.body,
    };
  },
});

export const TOOLS: readonly Tool[] = [
  today,
  tasksList,
  companiesSearch,
  companiesGet,
  leadsSearch,
  dealsList,
  inboxList,
  inboxGet,
  moneySummary,
  sitesList,
  sitesGet,
  changesList,
  shootsList,
  intakeList,
  tasksCreate,
  tasksUpdate,
  companiesAddNote,
  dealsUpdate,
  changesAddNote,
  changesSetState,
  inboxCreateDraft,
];
