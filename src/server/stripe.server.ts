import { and, eq, inArray, isNull, like, ne, notInArray, or } from "drizzle-orm";
import { Stripe } from "stripe";

import { adAccounts, adLedger, companies, deals, invoices, quotes, tasks } from "../db/schema.ts";
import { feeOf } from "../lib/ads.ts";
import { day } from "../lib/format.ts";
import { freeTime, isIntro, PLANS, type Terms } from "../lib/plans.ts";
import { adYear, type BalanceEntry, costLines, stripeYear, worksheet } from "../lib/tax.ts";
import * as ads from "./ads.server.ts";
import { credential, has, isLive } from "./connections.server.ts";
import { APP_URL, db, firstDeal, found, log, Problem, settleTasks } from "./core.server.ts";

export const stripeReady = () => has("stripe");
export const stripeLive = async () => isLive(await credential("stripe"));

async function client(): Promise<Stripe> {
  const key = await credential("stripe");
  if (!key) throw new Problem("Stripe is not connected. Connect it in Settings.");
  return new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });
}

type Company = typeof companies.$inferSelect;

/** Whether Stripe says the thing asked for is not in this account. */
const missing = (error: unknown) =>
  error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing";

async function customer(stripe: Stripe, company: Company): Promise<string> {
  const kept = company.stripeCustomerId;
  if (kept) {
    // A customer kept from another Stripe account, or deleted in Stripe, would fail the payment page.
    const there = await stripe.customers.retrieve(kept).catch((error: unknown) => {
      if (missing(error)) return undefined;
      throw error;
    });
    if (there && !there.deleted) return kept;
  }
  const made = await stripe.customers.create(
    { name: company.name, ...(company.email ? { email: company.email } : {}), metadata: { companyId: company.id } },
    // Asking twice at once must not make two customers. A replacement is a new request.
    kept ? undefined : { idempotencyKey: `customer-${company.id}` },
  );
  await db().update(companies).set({ stripeCustomerId: made.id }).where(eq(companies.id, company.id));
  return made.id;
}

/** Stripe's own page where a paying client changes their card, sees past payments or cancels. */
export async function billingPage(company: Company): Promise<string> {
  if (!company.stripeCustomerId) throw new Problem("There is no payment on file to manage yet.");
  const stripe = await client();
  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: company.stripeCustomerId,
      return_url: `${APP_URL()}/portal/${company.portalToken}?tab=billing`,
    });
    return session.url;
  } catch (error) {
    // Most often the customer portal is not switched on in Stripe's settings. The client cannot fix that.
    console.error("billing page", error);
    throw new Problem(
      "The billing page could not be opened just now. Reply to any of our emails and we will sort it out.",
    );
  }
}

/** Stripe's own payment page for the price this client signed for: the plan, and the setup fee when there is one. */
export async function checkout(company: Company, agreed: Terms): Promise<string> {
  const { plan } = agreed;
  if (company.subscriptionStatus === "active" || company.subscriptionStatus === "trialing")
    throw new Problem("This plan is already paid for.");
  // A second plan would bill them twice. The card is fixed on Stripe's own billing page instead.
  if (company.subscriptionStatus === "past_due" || company.subscriptionStatus === "unpaid")
    throw new Problem(
      "Your plan has already started and a payment did not go through. Use Manage billing to update your card.",
    );
  const stripe = await client();
  const p = PLANS[plan];
  const back = `${APP_URL()}/portal/${company.portalToken}`;
  // Free months that needed no card were used when the plan first started. Coming back, the plan is simply paid for.
  const free = isIntro(agreed) ? 0 : agreed.freeMonths;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: await customer(stripe, company),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: agreed.price,
          recurring: { interval: agreed.yearly ? "year" : "month" },
          product_data: { name: `${p.label} website plan` },
        },
      },
      ...(agreed.setup > 0
        ? [
            {
              quantity: 1,
              price_data: { currency: "usd", unit_amount: agreed.setup, product_data: { name: "Website setup" } },
            },
          ]
        : []),
    ],
    subscription_data: {
      metadata: { companyId: company.id, plan },
      // Stripe counts a free start in days.
      ...(free > 0 ? { trial_period_days: free * 30 } : {}),
    },
    metadata: { companyId: company.id, plan },
    success_url: `${back}?paid=1`,
    cancel_url: back,
  });
  if (!session.url) throw new Problem("Stripe did not return a payment page. Try again.");
  return session.url;
}

/** Something Stripe keeps under a name of our choosing, made the first time it is asked for. */
async function kept<T>(find: () => Promise<T>, make: () => Promise<T>): Promise<T> {
  try {
    return await find();
  } catch (error) {
    if (!missing(error)) throw error;
    return await make();
  }
}

/** Three weeks before the free months end is when to ask how it is going. */
const CHECK_IN = 21 * 86_400_000;

/**
 * Starts a plan on an introductory offer. No card is asked for. Stripe bills each free month at the full price
 * with a discount of the same amount, and the setup fee the same way on the first bill, so every invoice shows
 * what the plan is worth and comes to nothing. The plan is set to end with the free months: it goes on only when
 * the client chooses to continue, which is when a card is first asked for.
 */
export async function startIntro(company: Company, agreed: Terms): Promise<void> {
  if (!isIntro(agreed)) throw new Problem("This price has no introductory offer.");
  if (company.subscriptionId) throw new Problem("This plan has already started.");
  const stripe = await client();
  const who = await customer(stripe, company);
  const p = PLANS[agreed.plan];
  const months = agreed.freeMonths;
  const plan = await kept(
    () => stripe.products.retrieve(`studio-plan-${agreed.plan}`),
    () => stripe.products.create({ id: `studio-plan-${agreed.plan}`, name: `${p.label} website plan` }),
  );
  const setup = await kept(
    () => stripe.products.retrieve("studio-setup"),
    () => stripe.products.create({ id: "studio-setup", name: "Website setup" }),
  );
  const coupon = await kept(
    () => stripe.coupons.retrieve(`studio-intro-${months}`),
    () =>
      stripe.coupons.create({
        id: `studio-intro-${months}`,
        name: `Introductory offer, first ${freeTime(agreed)} free`,
        percent_off: 100,
        duration: "repeating",
        duration_in_months: months,
      }),
  );
  const metadata = { companyId: company.id, plan: agreed.plan, intro: "1" };
  // A schedule, so that Stripe itself ends the plan on the exact day the last free month does.
  const schedule = await stripe.subscriptionSchedules.create(
    {
      customer: who,
      start_date: "now",
      end_behavior: "cancel",
      metadata,
      phases: [
        {
          items: [
            {
              quantity: 1,
              price_data: {
                currency: "usd",
                unit_amount: agreed.price,
                recurring: { interval: "month" },
                product: plan.id,
              },
            },
          ],
          ...(p.setup > 0
            ? { add_invoice_items: [{ price_data: { currency: "usd", unit_amount: p.setup, product: setup.id } }] }
            : {}),
          discounts: [{ coupon: coupon.id }],
          duration: { interval: "month", interval_count: months },
          collection_method: "send_invoice",
          invoice_settings: { days_until_due: 14 },
          metadata,
        },
      ],
    },
    // Asking twice at once must not start two plans.
    { idempotencyKey: `intro-${company.id}` },
  );
  const subscriptionId = idOf(schedule.subscription);
  const endsAt = (schedule.phases[0]?.end_date ?? 0) * 1000;
  if (!subscriptionId || !endsAt) throw new Problem("Stripe did not start the plan. Try again.");
  await subscribed({ id: subscriptionId, metadata });
  await db().update(companies).set({ introEndsAt: endsAt }).where(eq(companies.id, company.id));
  await db()
    .insert(tasks)
    .values({
      companyId: company.id,
      title: `Check in with ${company.name}: their free months end on ${day(endsAt)}`,
      dueAt: Math.max(Date.now(), endsAt - CHECK_IN),
    });
  // The first bill would otherwise wait an hour as a draft. It is the one that shows what they were given.
  const first = idOf((await stripe.subscriptions.retrieve(subscriptionId)).latest_invoice);
  if (first) {
    const invoice = await stripe.invoices.retrieve(first);
    await keep(invoice.status === "draft" ? await stripe.invoices.finalizeInvoice(first) : invoice, company);
  }
}

/** Stripe's own page where a client on free months adds a card, which is how they choose to continue. */
export async function continuePage(company: Company): Promise<string> {
  if (!company.introEndsAt || !company.subscriptionId || !company.stripeCustomerId)
    throw new Problem("There are no free months to continue from.");
  const back = `${APP_URL()}/portal/${company.portalToken}?tab=billing`;
  const session = await (
    await client()
  ).checkout.sessions.create({
    mode: "setup",
    currency: "usd",
    customer: company.stripeCustomerId,
    metadata: { companyId: company.id, continues: company.subscriptionId },
    success_url: `${back}&continued={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  });
  if (!session.url) throw new Problem("Stripe did not return a page. Try again.");
  return session.url;
}

/**
 * The client added a card to continue: the plan no longer ends with the free months, and is charged to that card
 * from the first month that is not free. Safe to call twice, by the client's return and by Stripe's own message.
 */
export async function continued(company: Company, sessionId: string): Promise<void> {
  if (!company.introEndsAt || !company.subscriptionId) return;
  const stripe = await client();
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["setup_intent"] });
  const intent = typeof session.setup_intent === "string" ? null : session.setup_intent;
  const card = idOf(intent?.payment_method);
  if (
    session.mode !== "setup" ||
    session.status !== "complete" ||
    idOf(session.customer) !== company.stripeCustomerId ||
    session.metadata?.continues !== company.subscriptionId ||
    !card
  )
    return;
  const plan = await stripe.subscriptions.retrieve(company.subscriptionId);
  const schedule = idOf(plan.schedule);
  // Released, the plan carries on as it is. The discount ends by itself with the last free month.
  if (schedule) await stripe.subscriptionSchedules.release(schedule);
  await stripe.subscriptions.update(plan.id, {
    default_payment_method: card,
    collection_method: "charge_automatically",
    metadata: { intro: "0" },
  });
  await stripe.customers.update(company.stripeCustomerId!, { invoice_settings: { default_payment_method: card } });
  const moved = await db()
    .update(companies)
    .set({ introEndsAt: null, firstChargeAt: company.introEndsAt, updatedAt: Date.now() })
    .where(and(eq(companies.id, company.id), eq(companies.introEndsAt, company.introEndsAt)))
    .returning({ id: companies.id });
  if (moved.length === 0) return;
  await log(
    company.id,
    "paid",
    "Chose to continue after the free months",
    `First charge on ${day(company.introEndsAt)}`,
  );
  await settleTasks(company.id, `Check in with ${company.name}: their free months end`);
}

/** Ends the free months now, at the client's word or yours. Nothing is owed, and Stripe sends nothing more. */
export async function endIntro(company: Company): Promise<void> {
  if (!company.introEndsAt || !company.subscriptionId) throw new Problem("There are no free months to end.");
  const stripe = await client();
  const plan = await stripe.subscriptions.retrieve(company.subscriptionId);
  const schedule = idOf(plan.schedule);
  if (schedule) await stripe.subscriptionSchedules.cancel(schedule, { invoice_now: false, prorate: false });
  else if (plan.status !== "canceled") await stripe.subscriptions.cancel(plan.id, { prorate: false });
  await subscribed({ id: plan.id, metadata: plan.metadata });
}

/** What marks a subscription, and every invoice it makes, as a client's advertising and not their website plan. */
const ADS = "ads";

/**
 * Stripe's own page where a client connects a bank account and pays the first month of advertising. Bank debit
 * only: it costs a few dollars where a card costs tens, and a business cannot take it back months later. The budget
 * and the fee are two lines, on this page and on every bill after it.
 */
export async function adsCheckout(company: Company, account: ads.Account): Promise<string> {
  if (account.subscriptionStatus === "active" || account.subscriptionStatus === "trialing")
    throw new Problem("Your advertising payment is already set up.");
  if (account.subscriptionStatus === "past_due" || account.subscriptionStatus === "unpaid")
    throw new Problem("A payment did not go through. Use Manage billing to fix your bank details.");
  const stripe = await client();
  // Two payment pages finished, or one finished before Stripe told us, would take the money twice every month.
  // So Stripe itself is asked whether a payment for this account already exists.
  const had = await adsSubscriptions(stripe, company, account);
  if (had[0]) {
    await ads.subscription(account.id, had[0].id, had[0].status);
    throw new Problem("Your advertising payment is already set up. A bank payment takes up to a week to arrive.");
  }
  const fee = feeOf(account);
  const back = `${APP_URL()}/portal/${company.portalToken}?tab=ads`;
  const line = (name: string, cents: number) => ({
    quantity: 1,
    price_data: {
      currency: "usd",
      unit_amount: cents,
      recurring: { interval: "month" as const },
      product_data: { name },
    },
  });
  const metadata = {
    companyId: company.id,
    kind: ADS,
    accountId: account.id,
    adBudget: String(account.budget),
    adFee: String(fee),
  };
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: await customer(stripe, company),
    // A filter on what the Stripe account has switched on, so bank debit has to be on in Stripe's settings.
    allowed_payment_method_types: ["us_bank_account"],
    line_items: [
      line("Advertising budget, paid to Google for you at cost", account.budget),
      line("Advertising management", fee),
    ],
    subscription_data: { metadata },
    metadata,
    success_url: `${back}&adpaid=1`,
    cancel_url: back,
  });
  if (!session.url) throw new Problem("Stripe did not return a payment page. Try again.");
  return session.url;
}

/** Every subscription Stripe holds for this advertising account that could still take money. */
async function adsSubscriptions(stripe: Stripe, company: Company, account: ads.Account) {
  if (!company.stripeCustomerId) return [];
  const { data } = await stripe.subscriptions.list({ customer: company.stripeCustomerId, status: "all", limit: 100 });
  return data.filter(
    (one) =>
      one.metadata.kind === ADS &&
      one.metadata.accountId === account.id &&
      one.status !== "canceled" &&
      one.status !== "incomplete_expired",
  );
}

/**
 * Stops the monthly advertising payment. Stripe is asked what it holds, so one that Studio has not heard of yet is
 * stopped too. Nothing already paid is touched; a bank debit already on its way still arrives, and is refunded.
 */
export async function cancelAds(company: Company, account: ads.Account): Promise<void> {
  if (!(await stripeReady())) return;
  const stripe = await client();
  const live = await adsSubscriptions(stripe, company, account);
  const ids = new Set(live.map((one) => one.id));
  if (account.subscriptionId && account.subscriptionStatus !== "canceled") ids.add(account.subscriptionId);
  for (const id of ids)
    await stripe.subscriptions.cancel(id).catch((error: unknown) => {
      if (!missing(error)) throw error;
    });
}

/** Back from the payment page: ask Stripe now where the advertising payment stands. */
export async function confirmAds(company: Company, account: ads.Account): Promise<void> {
  if (!company.stripeCustomerId) return;
  const stripe = await client();
  const { data } = await stripe.subscriptions.list({ customer: company.stripeCustomerId, limit: 10 });
  const mine = data.find((one) => one.metadata.kind === ADS && one.metadata.accountId === account.id);
  if (!mine) return;
  await ads.subscription(account.id, mine.id, mine.status);
  const latest = idOf(mine.latest_invoice);
  if (latest) await adsInvoice(await stripe.invoices.retrieve(latest));
}

/** The advertising account an invoice belongs to, when it is an advertising invoice at all. */
async function adsInvoice(now: Stripe.Invoice, failed = false): Promise<void> {
  const from = now.parent?.subscription_details?.metadata;
  if (from?.kind !== ADS || !from.accountId || !now.id) return;
  const [account] = await db().select().from(adAccounts).where(eq(adAccounts.id, from.accountId));
  if (!account) return;
  // Stripe's messages can arrive late. A failure that was paid since is not a failure now.
  if (failed && now.status === "paid") return;
  if (failed) await ads.unpaid(account);
  else if (now.status === "paid")
    await ads.paid(account, { id: now.id, cents: now.amount_paid, fee: Number(from.adFee) || 0 });
}

/**
 * Money already received has gone back: refunded, or taken back by the payer's bank. When it paid for advertising,
 * it comes off that client's ad ledger and their ads stop.
 */
async function takenBack(event: Stripe.Event): Promise<void> {
  if (event.type !== "charge.refunded" && event.type !== "charge.dispute.created") return;
  const stripe = await client();
  const sent = event.data.object;
  const charge = "charge" in sent ? await stripe.charges.retrieve(idOf(sent.charge)!) : sent;
  const intent = idOf(charge.payment_intent);
  if (!intent) return;
  const { data } = await stripe.invoicePayments.list({
    payment: { type: "payment_intent", payment_intent: intent },
    limit: 1,
  });
  const invoiceId = idOf(data[0]?.invoice);
  if (!invoiceId) return;
  const [line] = await db().select().from(adLedger).where(eq(adLedger.invoiceId, invoiceId));
  if (!line) return;
  const [account] = await db().select().from(adAccounts).where(eq(adAccounts.id, line.accountId));
  if (!account) return;
  if (event.type === "charge.dispute.created")
    await ads.reversed(account, sent.amount, `dispute:${sent.id}`, "Their bank took a payment for the ads back.");
  else {
    // Stripe gives the total refunded so far on the charge. Only what is new since the last message is counted,
    // so a second part-refund does not count the first again.
    const before = (
      await db()
        .select()
        .from(adLedger)
        .where(like(adLedger.invoiceId, `refund:${charge.id}:%`))
    ).reduce((sum, one) => sum + one.cents, 0);
    await ads.reversed(
      account,
      charge.amount_refunded - before,
      `refund:${charge.id}:${charge.amount_refunded}`,
      "A payment for the ads was refunded.",
      "refund",
    );
  }
}

/** Turns a quote the client accepted into a Stripe invoice and returns its payment page. */
export async function invoiceQuote(quoteId: string): Promise<string | null> {
  const d = db();
  const [row] = await d
    .select()
    .from(quotes)
    .innerJoin(companies, eq(quotes.companyId, companies.id))
    .where(eq(quotes.id, quoteId));
  const { quotes: quote, companies: company } = found(row, "That quote");
  if (quote.status !== "accepted") throw new Problem("The client has not accepted this quote.");
  const stripe = await client();
  if (quote.stripeInvoiceId) return (await stripe.invoices.retrieve(quote.stripeInvoiceId)).hosted_invoice_url ?? null;
  const who = await customer(stripe, company);
  const invoice = await stripe.invoices.create(
    {
      customer: who,
      collection_method: "send_invoice",
      days_until_due: 14,
      description: quote.title,
      metadata: { companyId: company.id, quoteId },
    },
    { idempotencyKey: `quote-${quoteId}` },
  );
  for (const [at, item] of quote.items.entries()) {
    await stripe.invoiceItems.create(
      { customer: who, invoice: invoice.id!, amount: item.cents, currency: "usd", description: item.label },
      { idempotencyKey: `quote-${quoteId}-${at}` },
    );
  }
  const ready = await stripe.invoices.finalizeInvoice(invoice.id!, {}, { idempotencyKey: `quote-${quoteId}-final` });
  await d
    .update(quotes)
    .set({ stripeInvoiceId: ready.id ?? null })
    .where(eq(quotes.id, quoteId));
  return ready.hosted_invoice_url ?? null;
}

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === "string" ? value : value?.id);

export async function webhook(request: Request): Promise<Response> {
  const secret = await credential("stripeHook");
  if (!secret) return new Response("Not set up", { status: 503 });
  let event: Stripe.Event;
  try {
    event = await Stripe.webhooks.constructEventAsync(
      await request.text(),
      request.headers.get("stripe-signature") ?? "",
      secret,
      undefined,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  await handle(event);
  return new Response("ok");
}

export async function handle(event: Stripe.Event): Promise<void> {
  if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    await subscribed(event.data.object);
    return;
  }
  if (event.type === "checkout.session.completed") {
    const { companyId, continues } = event.data.object.metadata ?? {};
    if (!companyId || !continues) return;
    const [company] = await db().select().from(companies).where(eq(companies.id, companyId));
    if (company) await continued(company, event.data.object.id);
    return;
  }
  if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
    await takenBack(event);
    return;
  }
  await invoiced(event);
}

/**
 * Asks Stripe itself whether this client's plan has started. The client page calls it when they come back from
 * paying, so a webhook that is late, or never arrives, does not leave them staring at "confirming".
 */
export async function confirm(company: Company): Promise<void> {
  if (!company.stripeCustomerId || company.subscriptionStatus === "active") return;
  const { data } = await (await client()).subscriptions.list({ customer: company.stripeCustomerId, limit: 5 });
  const mine = data.find(
    (one) =>
      one.metadata.companyId === company.id &&
      one.metadata.kind !== ADS &&
      (one.status === "active" || one.status === "trialing"),
  );
  if (mine) await subscribed(mine);
}

/** Brings a company in step with one of its subscriptions, as Stripe has it now. */
async function subscribed(sent: Pick<Stripe.Subscription, "id" | "metadata">): Promise<void> {
  const d = db();
  {
    const { companyId, plan } = sent.metadata;
    if (!companyId) return;
    // Stripe may deliver events out of order, so ask for the state as it is now.
    const now = await (await client()).subscriptions.retrieve(sent.id);
    // Advertising is paid for apart from the website plan, and must never be mistaken for it.
    const marks = { ...sent.metadata, ...now.metadata };
    if (marks.kind === ADS) {
      const accountId = marks.accountId;
      if (accountId) await ads.subscription(accountId, now.id, now.status);
      return;
    }
    const [before] = await d.select().from(companies).where(eq(companies.id, companyId));
    if (!before || (before.subscriptionId && before.subscriptionId !== now.id && now.status !== "active")) return;
    const active = now.status === "active" || now.status === "trialing";
    const intro = marks.intro === "1";
    // Two messages about the same change can arrive together, so only the one that changes something goes on.
    const moved = await d
      .update(companies)
      .set({
        subscriptionId: now.id,
        subscriptionStatus: now.status,
        ...(plan ? { plan } : {}),
        ...(active ? { status: "client" } : now.status === "canceled" ? { status: "past" } : {}),
        // The free months are over the moment the plan is: ended, or carried on with a card.
        ...(active && intro ? {} : { introEndsAt: null }),
        updatedAt: Date.now(),
      })
      .where(
        and(
          eq(companies.id, companyId),
          or(
            isNull(companies.subscriptionStatus),
            ne(companies.subscriptionStatus, now.status),
            isNull(companies.subscriptionId),
            ne(companies.subscriptionId, now.id),
          ),
        ),
      )
      .returning({ id: companies.id });
    if (moved.length === 0) return;
    if (active && before.subscriptionStatus !== now.status) {
      await firstDeal(companyId, "won");
      await d
        .update(deals)
        .set({ stage: "won", nextStep: null, nextStepAt: null, updatedAt: Date.now() })
        .where(and(eq(deals.companyId, companyId), notInArray(deals.stage, ["won"])));
      // A paying client is no longer someone to write to or chase, so they leave the outreach queue.
      await d
        .update(companies)
        .set({ outreach: "replied", nextTouchAt: null })
        .where(and(eq(companies.id, companyId), inArray(companies.outreach, ["queued", "contacted"])));
      await log(companyId, "paid", intro ? "Free introductory months started" : "Subscription started", plan, "Stripe");
      await settleTasks(companyId, "Talk plan and price with ", `${before.name} signed.`);
      await d.insert(tasks).values({
        companyId,
        title: intro
          ? `${before.name} has started their free months. Finish their site and put it on their domain`
          : `${before.name} is paying. Finish their site and put it on their domain`,
        dueAt: Date.now(),
      });
    } else if (before.subscriptionStatus !== now.status) {
      await log(companyId, "billing", `Subscription is ${now.status.replace("_", " ")}`, null, "Stripe");
      if (now.status === "canceled")
        await d.insert(tasks).values({
          companyId,
          title: `${before.name}'s plan has ended. Talk to them, then pause their site`,
          dueAt: Date.now(),
        });
    }
  }
}

/** Keeps an invoice as Stripe has it now, and gives back how it was kept before. */
async function keep(now: Stripe.Invoice, company: Company) {
  const d = db();
  const values = {
    companyId: company.id,
    number: now.number,
    status: now.status ?? "draft",
    cents: now.total,
    fullCents: now.subtotal,
    url: now.hosted_invoice_url ?? null,
    createdAt: now.created * 1000,
  };
  const [before] = await d.select().from(invoices).where(eq(invoices.id, now.id!));
  await d
    .insert(invoices)
    .values({ id: now.id!, ...values })
    .onConflictDoUpdate({ target: invoices.id, set: values });
  return before;
}

async function invoiced(event: Stripe.Event): Promise<void> {
  const d = db();
  if (
    event.type === "invoice.finalized" ||
    event.type === "invoice.paid" ||
    event.type === "invoice.payment_failed" ||
    event.type === "invoice.voided"
  ) {
    const sent = event.data.object;
    if (!sent.id) return;
    const now = await (await client()).invoices.retrieve(sent.id);
    const customerId = idOf(now.customer);
    const [company] = customerId
      ? await d.select().from(companies).where(eq(companies.stripeCustomerId, customerId))
      : [];
    if (!company) return;
    const before = await keep(now, company);
    if (event.type === "invoice.payment_failed" || now.status === "paid")
      await adsInvoice(now, event.type === "invoice.payment_failed");
    if (event.type === "invoice.payment_failed") {
      await log(company.id, "billing", "A payment failed", now.number, "Stripe");
      await d.insert(tasks).values({
        companyId: company.id,
        title: `A payment failed for ${company.name}. Check in with them`,
        dueAt: Date.now(),
      });
    } else if (now.status === "paid" && before?.status !== "paid") {
      // A bill for a free month is settled the moment it is made. Nobody paid anything.
      if (now.total > 0) await log(company.id, "paid", "Invoice paid", now.number, "Stripe");
      await d.update(quotes).set({ status: "paid" }).where(eq(quotes.stripeInvoiceId, sent.id));
    }
  }
}

/**
 * A year's figures for the tax return: what Stripe took in, gave back and kept, and how much of it was clients'
 * advertising money. Read from Stripe each time, so it is always what Stripe itself would report.
 */
export async function taxYear(year: number) {
  const lines = await db().select({ kind: adLedger.kind, cents: adLedger.cents, date: adLedger.date }).from(adLedger);
  const ads = adYear(lines, year);
  const { costYear } = await import("./expenses.server.ts");
  const costs = await costYear(year);
  // Costs are recorded by hand, so they are shown whether or not Stripe is connected.
  if (!(await stripeReady()))
    return { year, connected: false as const, live: false, ads, costs, lines: costLines(costs) };
  const stripe = await client();
  // The year as it is in California: it turns at midnight there, eight hours after it does in Stripe's clock.
  const from = Date.UTC(year, 0, 1, 8) / 1000;
  const to = Date.UTC(year + 1, 0, 1, 8) / 1000;
  const entries: BalanceEntry[] = [];
  for await (const one of stripe.balanceTransactions.list({ created: { gte: from, lt: to }, limit: 100 }))
    entries.push({ category: one.reporting_category, amount: one.amount, fee: one.fee, created: one.created });
  const taken = stripeYear(entries);
  return {
    year,
    connected: true as const,
    live: await stripeLive(),
    stripe: taken,
    ads,
    costs,
    lines: worksheet(taken, ads, costs),
  };
}
