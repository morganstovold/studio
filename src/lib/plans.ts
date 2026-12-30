import { money } from "./format.ts";

export const PLANS = {
  starter: {
    label: "Starter",
    monthly: 3900,
    setup: 9900,
    pages: 1,
    includes: "One page with your services, photos, hours and contact details",
  },
  essential: { label: "Essential", monthly: 7900, setup: 25000, pages: 5, includes: "Up to 5 pages" },
  managed: {
    label: "Managed",
    monthly: 14900,
    setup: 25000,
    pages: 12,
    includes: "Up to 12 pages, plus a blog and a gallery you can update yourself at any time",
  },
} as const;

export type PlanKey = keyof typeof PLANS;
export const isPlan = (value: unknown): value is PlanKey => typeof value === "string" && value in PLANS;

/** A year paid at once costs this many months. */
export const YEAR_COSTS = 10;
export const MOST_FREE_MONTHS = 6;

/** What one client pays. Starts as the plan's standard price and can be changed for each client. */
export interface Terms {
  readonly plan: PlanKey;
  /** Cents for each month, or for each year when paid yearly. */
  readonly price: number;
  readonly yearly: boolean;
  /** Cents paid once at the start. Zero when waived. */
  readonly setup: number;
  /** Months at the start that cost nothing. */
  readonly freeMonths: number;
  /**
   * An introductory offer: the free months start without a card, each is billed at the full price with a discount
   * of the same amount, and the client may leave during them at any time. The plan goes on only if they choose to.
   */
  readonly intro: boolean;
  /** Why this client has this price. Only you see it. */
  readonly note?: string | null;
}

export const standard = (plan: PlanKey, yearly = false): Terms => ({
  plan,
  yearly,
  price: PLANS[plan].monthly * (yearly ? YEAR_COSTS : 1),
  setup: PLANS[plan].setup,
  freeMonths: 0,
  intro: false,
});

/** The offer made to a founding client: three months free with no card, and no setup fee. */
export const INTRO_MONTHS = 3;
/** True when these terms start with free months that need no card. */
export const isIntro = (t: Terms) => t.intro && t.freeMonths > 0;

/** What it comes to each month, to add clients up whether they pay monthly or yearly. */
export const eachMonth = (t: Terms) => (t.yearly ? Math.round(t.price / 12) : t.price);
export const dueToday = (t: Terms) => t.setup + (t.freeMonths > 0 ? 0 : t.price);
const months = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

/** "$59 a month, with the first 2 months free" */
export const priceOf = (t: Terms) =>
  `${money(t.price)} a ${t.yearly ? "year" : "month"}${t.freeMonths > 0 ? `, with the first ${months(t.freeMonths)} free` : ""}`;

/** "3 months", for the free months at the start. */
export const freeTime = (t: Terms) => months(t.freeMonths);

/** "Essential, $59 a month, no setup fee" */
export const termsOf = (t: Terms) =>
  `${PLANS[t.plan].label}, ${priceOf(t)}, ${t.setup > 0 ? `${money(t.setup)} setup` : "no setup fee"}${isIntro(t) ? ", introductory offer with no card" : ""}`;

/** How far below the standard price this is, each month. Zero when it is not lower. */
export const savedEachMonth = (t: Terms) => Math.max(0, PLANS[t.plan].monthly - eachMonth(t));

export type Tone = "gray" | "blue" | "violet" | "amber" | "green" | "red" | "cyan" | "pink";
interface Option {
  readonly value: string;
  readonly label: string;
  readonly tone: Tone;
}

export const STAGES: readonly Option[] = [
  { value: "lead", label: "Lead", tone: "gray" },
  { value: "concept", label: "Preview ready", tone: "cyan" },
  { value: "contacted", label: "Contacted", tone: "blue" },
  { value: "talking", label: "Talking", tone: "violet" },
  { value: "proposal", label: "Proposal sent", tone: "amber" },
  { value: "won", label: "Won", tone: "green" },
  { value: "not_now", label: "Not now", tone: "red" },
];
export const OPEN_STAGES = ["lead", "concept", "contacted", "talking", "proposal"];

export const COMPANY_STATUS: readonly Option[] = [
  { value: "lead", label: "Lead", tone: "blue" },
  { value: "client", label: "Client", tone: "green" },
  { value: "past", label: "Past client", tone: "gray" },
];

export const COMPANY_KIND: readonly Option[] = [
  { value: "charity", label: "Charity", tone: "violet" },
  { value: "business", label: "Business", tone: "amber" },
];

export const SITE_STATUS: readonly Option[] = [
  { value: "planning", label: "Planning", tone: "gray" },
  { value: "building", label: "Building", tone: "blue" },
  { value: "review", label: "In review", tone: "amber" },
  { value: "live", label: "Live", tone: "green" },
  { value: "paused", label: "Paused", tone: "red" },
];

export const CHANGE_STATUS: readonly Option[] = [
  { value: "new", label: "New", tone: "blue" },
  { value: "working", label: "Working", tone: "amber" },
  { value: "done", label: "Done", tone: "green" },
];

export const CHANGE_SIZE: readonly Option[] = [
  { value: "small", label: "Included", tone: "green" },
  { value: "quoted", label: "Needs a quote", tone: "amber" },
];

export const optionOf = (options: readonly Option[], value: string | null | undefined): Option =>
  options.find((o) => o.value === value) ?? { value: value ?? "", label: value || "None", tone: "gray" };

/** Subdomains of morgannstovold.com that no client site may take. */
const RESERVED = new Set(
  "www app api admin mail email smtp imap ftp ns1 ns2 studio ringdown jobs blog cms dev staging test status cdn assets static files docs help support login auth account billing pay portal dashboard crm preview".split(
    " ",
  ),
);

/** Says what is wrong with a preview name, or nothing when it can be used. */
export function slugProblem(slug: string): string | undefined {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/.test(slug)) return "Use 3 to 50 lowercase letters, numbers or dashes.";
  if (RESERVED.has(slug)) return `"${slug}" is reserved for your own sites.`;
  return undefined;
}

export const slugFrom = (name: string) =>
  name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/, "");
