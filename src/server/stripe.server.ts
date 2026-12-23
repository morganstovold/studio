import { and, eq, inArray, isNull, ne, notInArray, or } from "drizzle-orm";
import { Stripe } from "stripe";

import { companies, deals, invoices, quotes, tasks } from "../db/schema.ts";
import { PLANS, type Terms } from "../lib/plans.ts";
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
      ...(agreed.freeMonths > 0 ? { trial_period_days: agreed.freeMonths * 30 } : {}),
    },
    metadata: { companyId: company.id, plan },
    success_url: `${back}?paid=1`,
    cancel_url: back,
  });
  if (!session.url) throw new Problem("Stripe did not return a payment page. Try again.");
  return session.url;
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
    (one) => one.metadata.companyId === company.id && (one.status === "active" || one.status === "trialing"),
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
    const [before] = await d.select().from(companies).where(eq(companies.id, companyId));
    if (!before || (before.subscriptionId && before.subscriptionId !== now.id && now.status !== "active")) return;
    const active = now.status === "active" || now.status === "trialing";
    // Two messages about the same change can arrive together, so only the one that changes something goes on.
    const moved = await d
      .update(companies)
      .set({
        subscriptionId: now.id,
        subscriptionStatus: now.status,
        ...(plan ? { plan } : {}),
        ...(active ? { status: "client" } : now.status === "canceled" ? { status: "past" } : {}),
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
      await log(companyId, "paid", "Subscription started", plan, "Stripe");
      await settleTasks(companyId, "Talk plan and price with ", `${before.name} signed.`);
      await d.insert(tasks).values({
        companyId,
        title: `${before.name} is paying. Finish their site and put it on their domain`,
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
    const values = {
      companyId: company.id,
      number: now.number,
      status: now.status ?? "draft",
      cents: now.total,
      url: now.hosted_invoice_url ?? null,
      createdAt: now.created * 1000,
    };
    const [before] = await d.select().from(invoices).where(eq(invoices.id, sent.id));
    await d
      .insert(invoices)
      .values({ id: sent.id, ...values })
      .onConflictDoUpdate({ target: invoices.id, set: values });
    if (event.type === "invoice.payment_failed") {
      await log(company.id, "billing", "A payment failed", now.number, "Stripe");
      await d.insert(tasks).values({
        companyId: company.id,
        title: `A payment failed for ${company.name}. Check in with them`,
        dueAt: Date.now(),
      });
    } else if (now.status === "paid" && before?.status !== "paid") {
      await log(company.id, "paid", "Invoice paid", now.number, "Stripe");
      await d.update(quotes).set({ status: "paid" }).where(eq(quotes.stripeInvoiceId, sent.id));
    }
  }
}
