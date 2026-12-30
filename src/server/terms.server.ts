import { and, desc, eq, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";

import { agreements, companies, deals, terms } from "../db/schema.ts";
import { eachMonth, isPlan, OPEN_STAGES, standard, type Terms } from "../lib/plans.ts";
import { db } from "./core.server.ts";

const read = (row: typeof terms.$inferSelect | undefined): Terms | undefined =>
  row && isPlan(row.plan)
    ? {
        plan: row.plan,
        price: row.price,
        yearly: row.yearly,
        setup: row.setup,
        freeMonths: row.freeMonths,
        intro: row.intro,
        note: row.note,
      }
    : undefined;

/** The price you are offering a company: the one you set for them, or the standard price. */
export async function offerFor(companyId: string): Promise<Terms> {
  const [row] = await db()
    .select()
    .from(terms)
    .where(and(eq(terms.companyId, companyId), isNull(terms.agreementId)))
    .limit(1);
  return read(row) ?? standard("managed");
}

export async function saveOffer(companyId: string, offer: Terms) {
  const d = db();
  const values = { ...offer, note: offer.note || null, updatedAt: Date.now() };
  const changed = await d
    .update(terms)
    .set(values)
    .where(and(eq(terms.companyId, companyId), isNull(terms.agreementId)))
    .returning({ id: terms.id });
  if (!changed.length) await d.insert(terms).values({ companyId, ...values });
  // The pipeline should add up to what is really on the table.
  await d
    .update(deals)
    .set({ monthly: eachMonth(offer), setup: offer.setup, updatedAt: Date.now() })
    .where(and(eq(deals.companyId, companyId), inArray(deals.stage, OPEN_STAGES)));
}

/** Keeps the price an agreement was sent with, so a later change cannot alter what was signed. */
export async function keepWith(agreementId: string, companyId: string, agreed: Terms) {
  const d = db();
  await d.delete(terms).where(eq(terms.agreementId, agreementId));
  await d.insert(terms).values({ companyId, agreementId, ...agreed, note: agreed.note || null });
}

/** The price in the agreement a company signed last. An agreement from before prices were kept gets the standard one. */
export async function signedTerms(companyId: string): Promise<Terms | null> {
  const [row] = await db()
    .select({ plan: agreements.plan, kept: terms })
    .from(agreements)
    .leftJoin(terms, eq(terms.agreementId, agreements.id))
    .where(and(eq(agreements.companyId, companyId), eq(agreements.status, "signed")))
    .orderBy(desc(agreements.signedAt))
    .limit(1);
  if (!row) return null;
  return read(row.kept ?? undefined) ?? (isPlan(row.plan) ? standard(row.plan) : null);
}

/** The price you set for a company yourself, or nothing when you have not set one yet. */
export async function madeOffer(companyId: string): Promise<Terms | null> {
  const [row] = await db()
    .select()
    .from(terms)
    .where(and(eq(terms.companyId, companyId), isNull(terms.agreementId)))
    .limit(1);
  return read(row) ?? null;
}

/** The price each sent or signed agreement of a company carries. */
export async function termsByAgreement(companyId: string): Promise<Record<string, Terms>> {
  const rows = await db().select().from(terms).where(eq(terms.companyId, companyId));
  const all: Record<string, Terms> = {};
  for (const row of rows) {
    const kept = read(row);
    if (row.agreementId && kept) all[row.agreementId] = kept;
  }
  return all;
}

/**
 * What every company with a subscription pays, by company. Give states to count only those, such as the active
 * ones; a client still in free introductory months is then left out, because they pay nothing yet and may never.
 */
export async function payingNow(states?: string[]): Promise<Record<string, Terms>> {
  const d = db();
  const rows = await d
    .select({ id: companies.id, plan: companies.plan, signedAt: agreements.signedAt, kept: terms })
    .from(companies)
    .leftJoin(agreements, and(eq(agreements.companyId, companies.id), eq(agreements.status, "signed")))
    .leftJoin(terms, eq(terms.agreementId, agreements.id))
    .where(
      states
        ? and(
            inArray(companies.subscriptionStatus, states),
            // Free months bring nothing in yet, with a card saved or without.
            isNull(companies.introEndsAt),
            or(isNull(companies.firstChargeAt), lte(companies.firstChargeAt, Date.now())),
          )
        : isNotNull(companies.subscriptionId),
    )
    .orderBy(desc(agreements.signedAt));
  const all: Record<string, Terms> = {};
  for (const row of rows) {
    if (all[row.id]) continue;
    const pays = read(row.kept ?? undefined) ?? (isPlan(row.plan) ? standard(row.plan) : undefined);
    if (pays) all[row.id] = pays;
  }
  return all;
}
