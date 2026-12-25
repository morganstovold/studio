/**
 * The money rules of advertising run for a client. No provider is named here: Google Ads is the first, behind the
 * interface in server/ads.server.ts, and these sums are the same for any other.
 *
 * A client pays ahead. Each month they are charged the ad budget and Studio's fee together, before a cent is spent.
 * The provider then spends from what was paid, and the ledger says where every cent went. Studio never fronts ad
 * spend: when the paid balance cannot cover another two days, the ads pause.
 *
 * All amounts are cents.
 */

/** What a new client's ads start from. Each client's own terms can differ. */
export const AD_DEFAULTS = {
  /** Studio's fee, as a share of the month's ad budget. */
  feePercent: 20,
  /** The least the fee comes to in a month, however small the budget. */
  feeMin: 7500,
  /** The smallest monthly ad budget worth running. */
  budgetMin: 30_000,
} as const;

export interface AdTerms {
  /** What is spent on ads each month. */
  readonly budget: number;
  readonly feePercent: number;
  readonly feeMin: number;
}

export const standardAds = (budget: number = AD_DEFAULTS.budgetMin): AdTerms => ({
  budget,
  feePercent: AD_DEFAULTS.feePercent,
  feeMin: AD_DEFAULTS.feeMin,
});

/** Studio's fee for a month: the share of the budget, or the minimum when that is more. */
export const feeOf = (t: AdTerms): number => Math.max(Math.round((t.budget * t.feePercent) / 100), t.feeMin);
/** What the client is charged at the start of each month. */
export const monthlyCharge = (t: AdTerms): number => t.budget + feeOf(t);

/** Why these terms cannot be used, or null when they can. */
export function termsProblem(t: AdTerms): string | null {
  if (!Number.isInteger(t.budget) || t.budget < AD_DEFAULTS.budgetMin)
    return `The smallest ad budget is $${AD_DEFAULTS.budgetMin / 100} a month.`;
  if (t.feePercent < 0 || t.feePercent > 100) return "The fee is a share of the budget, from 0 to 100 percent.";
  if (!Number.isInteger(t.feeMin) || t.feeMin < 0) return "The smallest fee cannot be less than nothing.";
  return null;
}

/**
 * An ad service is given a budget for each day and may spend up to twice that on a busy one, but over a month no more
 * than this many days' worth. So a month's budget is divided by it, rounded down: never a cent over what was paid.
 */
export const DAYS_IN_A_BUDGET_MONTH = 30.4;
export const dailyBudget = (monthly: number): number => Math.floor(monthly / DAYS_IN_A_BUDGET_MONTH);

/**
 * One line of a client's ad ledger.
 *   paid     money the client paid ahead, budget and fee together
 *   spend    what the ad service spent, as it reported it
 *   fee      Studio's fee, taken from what was paid
 *   refund   unspent money given back
 *   adjust   a correction by hand, up or down, with a note saying why
 */
export const LEDGER_KINDS = ["paid", "spend", "fee", "refund", "adjust"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export interface LedgerLine {
  readonly kind: LedgerKind;
  /** Never negative, except an `adjust`, which may go either way. */
  readonly cents: number;
}

/** What is left of what the client paid, for ads still to run. */
export const balanceOf = (lines: readonly LedgerLine[]): number =>
  lines.reduce((sum, line) => sum + (line.kind === "paid" || line.kind === "adjust" ? line.cents : -line.cents), 0);

/** Whole days the balance still covers at this daily budget. */
export const daysLeft = (balance: number, daily: number): number =>
  daily <= 0 ? 0 : Math.max(0, Math.floor(balance / daily));

/**
 * Whether the ads must stop now. A service can spend up to twice the daily budget in a day, so they stop while two
 * days' worth is still unpaid for, not when the money is already gone.
 */
export const mustPause = (balance: number, daily: number): boolean => balance < daily * 2;

/** How the month's spend compares with where an even pace would be: 1 is on pace, 1.2 is a fifth ahead. */
export function pace(spent: number, budget: number, day: number, daysInMonth: number): number {
  const due = (budget * Math.min(Math.max(day, 1), daysInMonth)) / daysInMonth;
  return due <= 0 ? 0 : spent / due;
}

/** One day of one client's ads, as a service reports it. */
export interface AdDay {
  /** 2026-12-24 */
  readonly date: string;
  readonly impressions: number;
  readonly clicks: number;
  /** Calls, form messages and the like that the service counted as coming from an ad. */
  readonly conversions: number;
  readonly spend: number;
}

export interface AdTotals extends Omit<AdDay, "date"> {
  /** Cents for each click, or null with no clicks. */
  readonly perClick: number | null;
  /** Cents for each call or message, or null with none. */
  readonly perConversion: number | null;
}

export function totals(days: readonly AdDay[]): AdTotals {
  const sum = (pick: (day: AdDay) => number) => days.reduce((all, day) => all + pick(day), 0);
  const spend = sum((day) => day.spend);
  const clicks = sum((day) => day.clicks);
  const conversions = sum((day) => day.conversions);
  return {
    impressions: sum((day) => day.impressions),
    clicks,
    conversions,
    spend,
    perClick: clicks > 0 ? Math.round(spend / clicks) : null,
    perConversion: conversions > 0 ? Math.round(spend / conversions) : null,
  };
}

/** Google reports money in millionths of a dollar. */
export const centsFromMicros = (micros: number): number => Math.round(micros / 10_000);
export const microsFromCents = (cents: number): number => cents * 10_000;

/** The day it is where the account keeps its days, as 2026-12-24. */
export const dayIn = (timeZone: string, at: number = Date.now()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** A day some days before or after another, both as 2026-12-24. */
export function shiftDay(date: string, days: number): string {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/**
 * A service goes on correcting a day's figures for a while, so each read asks again for this many days back.
 * A read of only the newest day would keep a first guess for good.
 */
export const REREAD_DAYS = 14;
/** How long the figures may go unread while ads run before it counts as a fault to be told about. */
export const STALE_AFTER = 3 * 3_600_000;
/** While you enter the spending by hand: how long since the last entry before Studio asks for it. */
export const ENTER_AFTER = 30 * 3_600_000;

/** Whether this is a real day, written as 2026-12-24. February 31 is not. */
export const realDay = (date: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(date) && shiftDay(date, 0) === date;

/**
 * The monthly limit to put on the card that pays the service. It sits a quarter above the budget, rounded up to $25:
 * the limit inside the service is what holds spending to the budget, and a card that refuses an honest charge gets
 * the account suspended. The card is there for the day everything else has failed.
 */
export const cardLimitFor = (budget: number): number => Math.ceil((budget * 1.25) / 2500) * 2500;

/** What the client tells us before any ad is written. */
export interface AdBrief {
  /** What they most want calls about. */
  readonly services: string;
  /** Where their customers are: towns, or how far they travel. */
  readonly area: string;
  /** The number ads should ring. */
  readonly phone: string;
  /** Anything they do not want advertised, or anything else. */
  readonly notes: string;
}

export const briefProblem = (b: AdBrief): string | null =>
  b.services.trim().length < 3
    ? "Tell us what you most want calls about."
    : b.area.trim().length < 2
      ? "Tell us where your customers are."
      : b.phone.replace(/\D/g, "").length < 10
        ? "Give the phone number the ads should ring, with its area code."
        : null;

/** Everything the steps are judged from. */
export interface AdProgress {
  readonly offeredAt: number | null;
  readonly agreedAt: number | null;
  readonly briefAt: number | null;
  /** They have been through the payment page, whether or not the money has arrived. */
  readonly subscribed: boolean;
  readonly fundedAt: number | null;
  readonly externalId: string | null;
  readonly cardLast4: string | null;
  readonly capsAt: number | null;
  readonly launchedAt: number | null;
}

export const AD_STEPS = [
  { key: "terms", who: "you", label: "Set the budget and fee", needs: [] },
  { key: "agree", who: "client", label: "Agree to the advertising terms", needs: ["terms"] },
  { key: "brief", who: "client", label: "Say what to advertise", needs: ["agree"] },
  { key: "pay", who: "client", label: "Connect a bank account and pay the first month", needs: ["brief"] },
  { key: "funded", who: "bank", label: "First payment clears", needs: ["pay"] },
  { key: "account", who: "you", label: "Make their account at Google Ads", needs: ["agree"] },
  { key: "card", who: "you", label: "Make their card and add it at Google", needs: ["account"] },
  { key: "campaign", who: "you", label: "Build the campaigns and set the limits", needs: ["brief", "card"] },
  { key: "launch", who: "you", label: "Turn the ads on", needs: ["funded", "campaign"] },
] as const;
export type AdStepKey = (typeof AD_STEPS)[number]["key"];
export type AdStepWho = (typeof AD_STEPS)[number]["who"];

const DONE: Record<AdStepKey, (p: AdProgress) => boolean> = {
  terms: (p) => p.offeredAt !== null,
  agree: (p) => p.agreedAt !== null,
  brief: (p) => p.briefAt !== null,
  pay: (p) => p.subscribed || p.fundedAt !== null,
  funded: (p) => p.fundedAt !== null,
  account: (p) => !!p.externalId,
  card: (p) => !!p.cardLast4,
  campaign: (p) => p.capsAt !== null,
  launch: (p) => p.launchedAt !== null,
};

export interface AdStep {
  readonly key: AdStepKey;
  readonly who: AdStepWho;
  readonly label: string;
  readonly done: boolean;
  /** Not done, and everything it waits on is: it can be done now. */
  readonly open: boolean;
  /** The steps it still waits on, by label. */
  readonly waitsOn: readonly string[];
}

/** Every step in order, with which are done and which can be done now. A step never opens before what it needs. */
export function adSteps(p: AdProgress): AdStep[] {
  const done = (key: AdStepKey) => DONE[key](p);
  // Everything a step rests on, however far back. Terms changed after the brief was sent must be agreed to again
  // before payment opens, though payment names only the brief.
  const all = (key: AdStepKey): AdStepKey[] => {
    const needs: readonly AdStepKey[] = AD_STEPS.find((one) => one.key === key)!.needs;
    return [...new Set(needs.flatMap((need) => [...all(need), need]))];
  };
  return AD_STEPS.map((step) => {
    const waitsOn = all(step.key).filter((need) => !done(need));
    return {
      key: step.key,
      who: step.who,
      label: step.label,
      done: done(step.key),
      open: !done(step.key) && waitsOn.length === 0,
      waitsOn: waitsOn.map((need) => AD_STEPS.find((one) => one.key === need)!.label),
    };
  });
}

/** A step's label inside a sentence: its first letter small, and names such as Google left alone. */
export const lower = (label: string): string => label.charAt(0).toLowerCase() + label.slice(1);

/** Why a step cannot be done yet, or null when it can. Doing a finished step again is allowed: it corrects it. */
export function stepProblem(p: AdProgress, key: AdStepKey): string | null {
  const step = adSteps(p).find((one) => one.key === key)!;
  return step.waitsOn.length > 0 ? `That comes after: ${step.waitsOn.map(lower).join(", ")}.` : null;
}

const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2 })}`;

/**
 * The advertising terms a client agrees to, one paragraph to a line. What they agreed to is kept word for word, so
 * a change here never rewrites what someone already accepted.
 */
export function adTermsText(client: string, studio: string, t: AdTerms): string[] {
  const fee = feeOf(t);
  return [
    `${studio} will set up and run Google Ads advertising for ${client}.`,
    `Advertising budget: ${dollars(t.budget)} each month. ${studio} buys the advertising from Google for ${client}, as its agent, and the whole of this amount goes to Google at cost with nothing added. We set the limit at Google to this amount. Google can run a little over on a busy day; anything over comes out of the next month's budget and is never an extra charge.`,
    `Management fee: ${dollars(fee)} each month, for building, watching and improving the ads. It is shown on its own line of every bill, apart from the budget. No fee is taken for a month in which no payment is taken.`,
    `Payment: ${dollars(monthlyCharge(t))} is taken from your bank account each month, ahead of the advertising it pays for. You allow us to take this amount each month until the advertising ends, and you can withdraw that by writing to us. If the amount is ever going to change, we tell you at least 10 days before and you must agree first. Ads start once the first payment has cleared, which takes up to a week.`,
    `If a payment does not go through, we pause the ads as soon as we are told, normally the same day, and start them again when it does. If your bank takes a payment back after Google has spent it, you still owe what was spent, plus the bank's fee.`,
    `Budget that Google has already spent cannot be given back. Budget not spent in a month is carried into the next month. Any budget still unspent when the advertising ends is returned to the bank account you paid from within 30 days, once Google's final charges are in.`,
    `Each month we send you what Google charged, with impressions, clicks, calls and messages.`,
    `Advertising brings visitors, calls and messages. No number of them, and no amount of sales, is promised. Google decides which ads run and may refuse, limit or suspend ads or the account. That is outside our control; we tell you and work to fix it.`,
    `You confirm that what we advertise for you is true and that you hold any licence your trade needs. Tell us of anything that must appear in your ads, such as a licence number.`,
    `Either of us can end the advertising at any time by writing to the other, and email counts as writing. The ads stop, no further payment is taken, and the fee already paid for that month is kept.`,
    `The Google Ads account, its ads and its figures belong to ${client}. You allow us to accept Google's advertising terms for you. Ask at any time and we give you the account number and your own sign-in. If the advertising ends we take our card off and hand the account over.`,
    `Our total liability for the advertising is limited to the management fees you paid in the 12 months before the claim, and neither of us is liable for lost profits. This does not limit what you owe for advertising already bought. If you have a website agreement with us, its sections on liability, your content and general terms apply here too; where the two differ about advertising, these terms come first. California law applies, and any court case is brought in Solano County, in small claims court where it qualifies.`,
  ];
}
