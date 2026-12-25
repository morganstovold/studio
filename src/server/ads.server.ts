/**
 * Advertising for clients. Everything Studio asks of an ad service goes through `AdsProvider`, so the money rules
 * (lib/ads.ts), the ledger and the screens never name a service. Google Ads is the first; it answers "not connected"
 * until its keys are in Settings and its calls are written. Until then you do at Google by hand what Studio would
 * do, and Studio tells you when.
 *
 * Three rules hold everywhere in this file:
 *   - No ad runs on money that has not arrived. Launch and resume both check the ledger.
 *   - Whatever stops the ads says so out loud. A pause that Studio could not make itself becomes an alert and a
 *     task due now, never a silent line in a log.
 *   - Money lines that belong together are written together, or not at all.
 */
import { and, asc, eq, isNotNull } from "drizzle-orm";

import * as t from "../db/schema.ts";
import {
  type AdBrief,
  type AdDay,
  type AdProgress,
  type AdStepKey,
  type AdTerms,
  adSteps,
  adTermsText,
  balanceOf,
  briefProblem,
  cardLimitFor,
  dailyBudget,
  dayIn,
  ENTER_AFTER,
  feeOf,
  type LedgerKind,
  monthlyCharge,
  mustPause,
  realDay,
  REREAD_DAYS,
  shiftDay,
  STALE_AFTER,
  stepProblem,
  termsProblem,
} from "../lib/ads.ts";
import { db, log, Problem, sha256 } from "./core.server.ts";

export type Account = typeof t.adAccounts.$inferSelect;
type ProviderKey = Account["provider"];

export interface AdsProvider {
  readonly key: ProviderKey;
  /** As a person would say it: "Google Ads". */
  readonly label: string;
  /** Whether Studio holds what it needs to call the service at all. */
  ready(): Promise<boolean>;
  /** Makes the client's own account under Studio's manager account, and gives back its number there. */
  createAccount(company: { name: string; website: string | null }): Promise<string>;
  /** Cents a day, across everything the account runs. */
  setDailyBudget(externalId: string, cents: number): Promise<void>;
  pause(externalId: string): Promise<void>;
  resume(externalId: string): Promise<void>;
  /** One line for each day from `from` to `to`, both as 2026-12-24 and both included. */
  days(externalId: string, from: string, to: string): Promise<AdDay[]>;
}

const NOT_CONNECTED = "Google Ads is not connected yet. It needs a manager account and API access first.";
const notConnected = (): never => {
  throw new Problem(NOT_CONNECTED);
};

/** Google Ads. The calls are still to be written: they need the manager account and the API token to try against. */
const google: AdsProvider = {
  key: "google",
  label: "Google Ads",
  ready: async () => false,
  createAccount: async () => notConnected(),
  setDailyBudget: async () => notConnected(),
  pause: async () => notConnected(),
  resume: async () => notConnected(),
  days: async () => notConnected(),
};

const PROVIDERS: Record<ProviderKey, AdsProvider> = { google };
export const providerOf = (key: ProviderKey): AdsProvider => PROVIDERS[key];

export async function accountOf(companyId: string, provider: ProviderKey = "google"): Promise<Account | null> {
  const [found] = await db()
    .select()
    .from(t.adAccounts)
    .where(and(eq(t.adAccounts.companyId, companyId), eq(t.adAccounts.provider, provider)));
  return found ?? null;
}

const again = async (id: string): Promise<Account> => {
  const [found] = await db().select().from(t.adAccounts).where(eq(t.adAccounts.id, id));
  if (!found) throw new Problem("That advertising account no longer exists.");
  return found;
};

const change = (id: string, values: Partial<typeof t.adAccounts.$inferInsert>) =>
  db()
    .update(t.adAccounts)
    .set({ ...values, updatedAt: Date.now() })
    .where(eq(t.adAccounts.id, id));

const linesOf = (accountId: string) =>
  db()
    .select()
    .from(t.adLedger)
    .where(eq(t.adLedger.accountId, accountId))
    .orderBy(asc(t.adLedger.date), asc(t.adLedger.createdAt));

const task = (companyId: string, title: string) => db().insert(t.tasks).values({ companyId, title, dueAt: Date.now() });

const nameOf = async (companyId: string) =>
  (await db().select({ name: t.companies.name }).from(t.companies).where(eq(t.companies.id, companyId)))[0]?.name ??
  "This client";

export const progressOf = (a: Account): AdProgress => ({
  offeredAt: a.offeredAt,
  agreedAt: a.agreedAt,
  briefAt: a.briefAt,
  subscribed: !!a.subscriptionId,
  fundedAt: a.fundedAt,
  externalId: a.externalId,
  cardLast4: a.cardLast4,
  capsAt: a.capsAt,
  launchedAt: a.launchedAt,
});

const need = (a: Account, step: AdStepKey) => {
  const problem = stepProblem(progressOf(a), step);
  if (problem) throw new Problem(problem);
};

/** Everything a screen shows about one client's ads: the terms, the steps, and where the money stands. */
export async function adsOf(companyId: string) {
  const account = await accountOf(companyId);
  if (!account) return null;
  const lines = await linesOf(account.id);
  const balance = balanceOf(lines);
  const daily = dailyBudget(account.budget);
  const connected = await providerOf(account.provider).ready();
  return {
    account,
    provider: providerOf(account.provider).label,
    connected,
    steps: adSteps(progressOf(account)),
    fee: feeOf(account),
    charge: monthlyCharge(account),
    daily,
    cardLimit: cardLimitFor(account.budget),
    balance,
    low: mustPause(balance, daily),
    /** Ads are running and nobody has read the figures for too long: three hours connected, a day and a bit by hand. */
    stale:
      account.status === "active" && Date.now() - (account.checkedAt ?? 0) > (connected ? STALE_AFTER : ENTER_AFTER),
    today: dayIn(account.timeZone),
    lines,
  };
}

/**
 * Sets the budget and the fee and puts the steps on the client's page. Free to change until the client has agreed.
 * After that the terms are theirs too: changing them asks for their agreement again, and once a bank payment is
 * set up they are fixed, because the amount Stripe takes each month was fixed with them.
 */
export async function start(company: { id: string }, terms: AdTerms, provider: ProviderKey = "google"): Promise<void> {
  const problem = termsProblem(terms);
  if (problem) throw new Problem(problem);
  const had = await accountOf(company.id, provider);
  if (had?.status === "ended")
    throw new Problem("This client's advertising has ended. Starting it again is not built yet.");
  if (had?.subscriptionId)
    throw new Problem(
      "Their bank payment is already set up for the amount they agreed to, so the budget cannot be changed here yet.",
    );
  const same = had && had.budget === terms.budget && had.feePercent === terms.feePercent && had.feeMin === terms.feeMin;
  if (had)
    await change(had.id, {
      ...terms,
      offeredAt: had.offeredAt ?? Date.now(),
      // New terms are not what they agreed to.
      ...(same
        ? {}
        : {
            agreedAt: null,
            agreedName: null,
            agreedEmail: null,
            agreedText: null,
            agreedIp: null,
            agreedAgent: null,
            agreedHash: null,
          }),
    });
  else
    await db()
      .insert(t.adAccounts)
      .values({ companyId: company.id, provider, ...terms, offeredAt: Date.now() });
  await log(
    company.id,
    "ads",
    had ? "Ad terms changed" : "Ads onboarding started",
    `$${terms.budget / 100} a month on ads, $${feeOf(terms) / 100} fee`,
  );
}

/** The client agrees to the terms as they stand now. The words are kept exactly as they read them. */
export async function agree(
  a: Account,
  client: string,
  studio: string,
  signer: { name: string; email: string; ip: string | null; agent: string | null },
  /** The monthly amount on the page they read. Terms changed since then are not what they are agreeing to. */
  saw: number,
): Promise<void> {
  need(a, "agree");
  if (a.agreedAt) return;
  if (saw !== monthlyCharge(a))
    throw new Problem("The terms changed while this page was open. Read them again, then agree.");
  const text = adTermsText(client, studio, a).join("\n\n");
  const hash = await sha256(text);
  await change(a.id, {
    agreedAt: Date.now(),
    agreedName: signer.name,
    agreedEmail: signer.email,
    agreedText: text,
    agreedIp: signer.ip,
    agreedAgent: signer.agent?.slice(0, 200) ?? null,
    agreedHash: hash,
  });
  // The timeline keeps this even if the terms are changed later and agreed to again.
  await log(
    a.companyId,
    "ads",
    "Agreed to the advertising terms",
    `${signer.name}, ${signer.email}. $${a.budget / 100} budget, $${feeOf(a) / 100} fee. Text ${hash.slice(0, 16)}`,
    signer.name,
  );
  await task(a.companyId, `${client} agreed to ads. Make their Google Ads account and card`);
}

export async function saveBrief(a: Account, brief: AdBrief, by: string): Promise<void> {
  need(a, "brief");
  const problem = briefProblem(brief);
  if (problem) throw new Problem(problem);
  await change(a.id, { brief, briefAt: a.briefAt ?? Date.now() });
  await log(a.companyId, "ads", "Said what to advertise", brief.services.slice(0, 140), by);
}

/** The account number at the service, as you copied it from there. Google's is ten digits. */
export async function setExternal(a: Account, number: string): Promise<void> {
  need(a, "account");
  const digits = number.replace(/\D/g, "");
  if (digits.length !== 10) throw new Problem("A Google Ads account number has ten digits, like 123-456-7890.");
  await change(a.id, { externalId: digits });
  await log(a.companyId, "ads", "Google Ads account made", digits.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3"));
}

/** The card that pays the service. Only its last four digits and its limit are kept: the number itself never is. */
export async function setCard(a: Account, last4: string, limit: number): Promise<void> {
  need(a, "card");
  if (!/^\d{4}$/.test(last4)) throw new Problem("Give the last four digits of the card, and only those.");
  const right = `Set it to $${cardLimitFor(a.budget) / 100}.`;
  if (!Number.isInteger(limit) || limit < a.budget)
    throw new Problem(
      `A card limit under the budget would refuse an honest charge, and Google suspends accounts for that. ${right}`,
    );
  if (limit > a.budget * 2) throw new Problem(`That limit is more than twice the budget. ${right}`);
  await change(a.id, { cardLast4: last4, cardLimit: limit });
  await log(a.companyId, "ads", "Card added at Google", `Ending ${last4}, $${limit / 100} a month`);
}

/** You confirm the limits are set inside the service itself, which is where spending is really held. */
export async function confirmCaps(a: Account): Promise<void> {
  need(a, "campaign");
  await change(a.id, { capsAt: Date.now() });
  await log(a.companyId, "ads", "Campaigns built and limits set", `$${dailyBudget(a.budget) / 100} a day`);
}

/**
 * Turns the ads on, for the first time or after a pause. Refused unless the money for the next two days is already
 * here. Without a connected service you switch them on at Google yourself, and this records that you did.
 */
export async function run(a: Account): Promise<void> {
  if (a.status === "ended") throw new Problem("This client's advertising has ended.");
  if (a.status === "active") return;
  need(a, "launch");
  const balance = balanceOf(await linesOf(a.id));
  if (mustPause(balance, dailyBudget(a.budget)))
    throw new Problem(
      balance <= 0
        ? "Nothing has been paid ahead for these ads, so they stay off."
        : `Only $${(balance / 100).toFixed(2)} is left of what they paid, so the ads stay off.`,
    );
  if (a.subscriptionStatus && !["active", "trialing"].includes(a.subscriptionStatus))
    throw new Problem("Their last bank payment did not go through. Ads stay off until it does.");
  const provider = providerOf(a.provider);
  if (a.externalId && (await provider.ready())) await provider.resume(a.externalId);
  await change(a.id, {
    status: "active",
    pausedWhy: null,
    alert: null,
    launchedAt: a.launchedAt ?? Date.now(),
    readThrough: a.readThrough ?? dayIn(a.timeZone),
    checkedAt: Date.now(),
  });
  await log(a.companyId, "ads", a.launchedAt ? "Ads turned back on" : "Ads turned on");
}

/**
 * Stops the ads. When Studio can reach the service it pauses them itself. When it cannot, or the pause fails, the
 * account is marked as needing you and a task is due now, because ads that should be off are spending money.
 */
export async function stop(a: Account, why: string, by: "You" | "Studio" | "Stripe" = "Studio"): Promise<void> {
  if (a.status !== "active") {
    // Not running, so nothing to pause. The newer reason is still worth showing.
    if (a.status !== "ended") await change(a.id, { pausedWhy: why });
    return;
  }
  const provider = providerOf(a.provider);
  let alert: string | null = null;
  if (a.externalId && (await provider.ready())) {
    await provider.pause(a.externalId).catch((error: unknown) => {
      console.error("ads pause", error);
      alert = `Studio could not pause the ads at ${provider.label}. Pause them there now. ${why}`;
    });
  } else if (by !== "You") alert = `Pause the ads at ${provider.label} now. ${why}`;
  await change(a.id, { status: "paused", pausedWhy: why, alert });
  await log(a.companyId, "ads", "Ads paused", why, by);
  if (alert) await task(a.companyId, `Pause ${await nameOf(a.companyId)}'s ads at ${provider.label} now. ${why}`);
}

/** You have paused the ads at the service yourself, so the alert asking for it is settled. */
export async function clearAlert(a: Account): Promise<void> {
  await change(a.id, { alert: null });
  await log(a.companyId, "ads", "Ads paused at Google by hand");
}

/** The advertising is over. What is left of what they paid is theirs, so a task asks you to return it. */
export async function end(a: Account): Promise<void> {
  if (a.status === "ended") return;
  if (a.status === "active") await stop(a, "The advertising has ended.", "You");
  const balance = balanceOf(await linesOf(a.id));
  await change(a.id, { status: "ended", pausedWhy: "The advertising has ended." });
  await log(a.companyId, "ads", "Advertising ended");
  if (balance > 0)
    await task(
      a.companyId,
      `Return $${(balance / 100).toFixed(2)} of unspent ad budget to ${await nameOf(a.companyId)}, through Stripe. Their ad ledger records it by itself`,
    );
}

/** A line added by hand: money returned, or a correction. Always with a note saying why. */
export async function addLine(
  a: Account,
  kind: Extract<LedgerKind, "refund" | "adjust">,
  cents: number,
  note: string,
): Promise<void> {
  if (!Number.isInteger(cents) || cents === 0 || (kind === "refund" && cents < 0))
    throw new Problem("Give an amount. Only a correction may be less than nothing.");
  if (note.trim().length < 3) throw new Problem("Say why, so the ledger explains itself later.");
  await db()
    .insert(t.adLedger)
    .values({ accountId: a.id, kind, cents, date: dayIn(a.timeZone), note: note.trim() });
  await log(a.companyId, "ads", kind === "refund" ? "Ad money returned" : "Ad ledger corrected", note.trim());
  await judge(await again(a.id));
}

/**
 * A payment cleared. What was really paid goes on the ledger with Studio's fee taken off beside it, in one write, so
 * the balance is ad money and nothing else and can never show the fee as spendable. Counted once however often
 * Stripe says so.
 */
export async function paid(a: Account, invoice: { id: string; cents: number; fee: number }): Promise<void> {
  if (invoice.cents <= 0) return;
  const [seen] = await db().select({ id: t.adLedger.id }).from(t.adLedger).where(eq(t.adLedger.invoiceId, invoice.id));
  if (seen) return;
  const date = dayIn(a.timeZone);
  // A bank debit already on its way when the advertising ended still arrives. All of it is theirs: no fee is taken
  // for a month with no ads.
  const late = a.status === "ended";
  const fee = late ? 0 : Math.min(Math.max(invoice.fee, 0), invoice.cents);
  const d = db();
  await d.batch([
    d.insert(t.adLedger).values({
      accountId: a.id,
      kind: "paid",
      cents: invoice.cents,
      date,
      note: late ? "Arrived after the advertising ended" : "Month paid ahead",
      invoiceId: invoice.id,
    }),
    d.insert(t.adLedger).values({
      accountId: a.id,
      kind: "fee",
      cents: fee,
      date,
      note: "Studio's fee for the month",
      invoiceId: `${invoice.id}:fee`,
    }),
    d
      .update(t.adAccounts)
      .set({ fundedAt: a.fundedAt ?? Date.now(), updatedAt: Date.now() })
      .where(eq(t.adAccounts.id, a.id)),
  ]);
  await log(a.companyId, "ads", "Ad payment cleared", `$${(invoice.cents / 100).toFixed(2)}`, "Stripe");
  const name = await nameOf(a.companyId);
  if (late) {
    await task(
      a.companyId,
      `A $${(invoice.cents / 100).toFixed(2)} ad payment from ${name} arrived after their advertising ended. Refund it in Stripe`,
    );
    return;
  }
  if (!a.fundedAt) await task(a.companyId, `${name}'s first ad payment cleared. Finish the setup and turn the ads on`);
  else if (a.status === "paused") await task(a.companyId, `${name}'s ad payment cleared. Turn their ads back on`);
}

/**
 * Money that was counted has gone back: a bank returned the debit, or it was refunded or disputed. It comes off the
 * ledger at once and the ads stop, because they were about to run on money that is no longer there.
 */
export async function reversed(
  a: Account,
  cents: number,
  id: string,
  why: string,
  kind: "adjust" | "refund" = "adjust",
): Promise<void> {
  if (cents <= 0) return;
  const inserted = await db()
    .insert(t.adLedger)
    .values({
      accountId: a.id,
      kind,
      // A refund is written as the amount that left. A correction is written with its sign.
      cents: kind === "refund" ? cents : -cents,
      date: dayIn(a.timeZone),
      note: why,
      invoiceId: id,
    })
    .onConflictDoNothing({ target: t.adLedger.invoiceId })
    .returning({ id: t.adLedger.id });
  if (inserted.length === 0) return;
  await log(a.companyId, "ads", "Ad payment taken back", `$${(cents / 100).toFixed(2)}. ${why}`, "Stripe");
  const now = await again(a.id);
  // A running account gets its own alert from the stop. One that is not running still needs you to know.
  if (now.status !== "active" && kind === "adjust")
    await task(
      a.companyId,
      `$${(cents / 100).toFixed(2)} of ${await nameOf(a.companyId)}'s ad money was taken back. ${why}`,
    );
  await stop(now, why, "Stripe");
}

/** Keeps the account in step with its Stripe subscription. A payment that fails stops the ads the same day. */
export async function subscription(accountId: string, id: string, status: string): Promise<void> {
  const [a] = await db().select().from(t.adAccounts).where(eq(t.adAccounts.id, accountId));
  if (!a) return;
  // A cancelled attempt at the payment page must not replace the subscription that is paying.
  if (a.subscriptionId && a.subscriptionId !== id && !["active", "trialing"].includes(status)) return;
  if (a.subscriptionId === id && a.subscriptionStatus === status) return;
  await change(a.id, { subscriptionId: id, subscriptionStatus: status });
  if (!a.subscriptionId) await log(a.companyId, "ads", "Bank payment for ads set up", null, "Stripe");
  if (["past_due", "unpaid", "canceled", "incomplete_expired", "paused"].includes(status))
    await stop(await again(a.id), "A bank payment for the ads did not go through.", "Stripe");
}

/** A payment failed. The subscription's own status usually says so too; this does not wait for it. */
export const unpaid = (a: Account) => stop(a, "A bank payment for the ads did not go through.", "Stripe");

/** Whether the account may go on running on what is left, and the stop when it may not. */
async function judge(a: Account): Promise<void> {
  if (a.status !== "active") return;
  if (mustPause(balanceOf(await linesOf(a.id)), dailyBudget(a.budget)))
    await stop(a, "The money paid ahead has nearly run out.");
}

/** One day's spend, replacing whatever that day said before. The old line and the new go in one write. */
async function spendOn(accountId: string, date: string, cents: number, note?: string): Promise<void> {
  const d = db();
  const drop = d
    .delete(t.adLedger)
    .where(and(eq(t.adLedger.accountId, accountId), eq(t.adLedger.kind, "spend"), eq(t.adLedger.date, date)));
  if (cents > 0)
    await d.batch([drop, d.insert(t.adLedger).values({ accountId, kind: "spend", cents, date, note: note ?? null })]);
  else await drop;
}

/** What Google shows as a day's cost, typed in by you while Studio cannot read it itself. */
export async function recordSpend(a: Account, date: string, cents: number): Promise<void> {
  if (!realDay(date) || date > dayIn(a.timeZone))
    throw new Problem("Give a day that has already begun, like 2026-12-24.");
  if (!Number.isInteger(cents) || cents < 0) throw new Problem("Give the day's cost as Google shows it.");
  await spendOn(a.id, date, cents, "Entered by hand");
  await change(a.id, { checkedAt: Date.now() });
  await judge(await again(a.id));
}

/**
 * Reads the service's figures and writes each day's spend to the ledger, then stops the ads when what is left
 * cannot cover two more days. Every read asks again for the last two weeks, since a service corrects past days.
 * Safe to run again at any time.
 */
export async function settle(a: Account): Promise<void> {
  const provider = providerOf(a.provider);
  if (a.status !== "active" || !a.externalId || !(await provider.ready())) return;
  const to = dayIn(a.timeZone);
  const earliest = a.launchedAt ? dayIn(a.timeZone, a.launchedAt) : to;
  const back = shiftDay(a.readThrough ?? to, -REREAD_DAYS);
  const days = await provider.days(a.externalId, back < earliest ? earliest : back, to);
  for (const day of days) {
    await db()
      .insert(t.adDays)
      .values({ accountId: a.id, ...day })
      .onConflictDoUpdate({ target: [t.adDays.accountId, t.adDays.date], set: day });
    await spendOn(a.id, day.date, day.spend);
  }
  await change(a.id, { readThrough: to, checkedAt: Date.now() });
  await judge(await again(a.id));
}

/** For the schedule: every running account is read about once an hour, and one that cannot be read is stopped. */
export async function tick(): Promise<void> {
  const running = await db()
    .select()
    .from(t.adAccounts)
    .where(and(eq(t.adAccounts.status, "active"), isNotNull(t.adAccounts.externalId)));
  for (const a of running) {
    if (Date.now() - (a.checkedAt ?? 0) < 55 * 60_000) continue;
    if (!(await providerOf(a.provider).ready())) {
      // Entered by hand, Studio knows only what you tell it. Ads that run with no figures get asked about, once
      // for each lapse, because money Studio cannot see is money it cannot stop.
      const since = a.checkedAt ?? a.launchedAt ?? 0;
      if (Date.now() - since > ENTER_AFTER && (a.remindedAt ?? 0) < since) {
        await change(a.id, { remindedAt: Date.now() });
        await task(
          a.companyId,
          `Enter what ${await nameOf(a.companyId)}'s ads cost at Google since the last entry. Studio cannot tell whether their money is running out`,
        );
      }
      continue;
    }
    await settle(a).catch(async (error: unknown) => {
      console.error("ads settle", a.id, error);
      // Past the limit the ads are running unwatched, which is a stop, not a note.
      if (Date.now() - (a.checkedAt ?? 0) > STALE_AFTER)
        await stop(a, "Studio has not been able to read this account's spending for three hours.");
    });
  }
}
