import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import * as t from "../db/schema.ts";
import { OPEN_STAGES } from "../lib/plans.ts";
import { db, log, Problem, readSetting, writeSetting } from "./core.server.ts";

const paying = (status: string | null) => status === "active" || status === "trialing" || status === "past_due";

/** Whether a company has said no, and nothing has reopened the deal since: not you, and not a newer agreement. */
export async function declinedNow(companyId: string): Promise<boolean> {
  const d = db();
  const [[last], [sent]] = await Promise.all([
    d
      .select({ kind: t.events.kind, at: t.events.createdAt })
      .from(t.events)
      .where(and(eq(t.events.companyId, companyId), inArray(t.events.kind, ["declined", "reopened"])))
      .orderBy(desc(t.events.createdAt))
      .limit(1),
    d
      .select({ at: t.agreements.createdAt })
      .from(t.agreements)
      .where(and(eq(t.agreements.companyId, companyId), eq(t.agreements.status, "sent")))
      .orderBy(desc(t.agreements.createdAt))
      .limit(1),
  ]);
  return last?.kind === "declined" && !(sent && sent.at > last.at);
}

/** Takes back what is waiting on them, so nothing can be signed or accepted after a deal has ended. */
async function takeBack(companyId: string, signedToo: boolean) {
  const d = db();
  await d
    .update(t.agreements)
    .set({ status: "withdrawn" })
    .where(
      and(
        eq(t.agreements.companyId, companyId),
        inArray(t.agreements.status, signedToo ? ["sent", "signed"] : ["sent"]),
      ),
    );
  await d
    .update(t.quotes)
    .set({ status: "withdrawn" })
    .where(and(eq(t.quotes.companyId, companyId), eq(t.quotes.status, "sent")));
  await d
    .update(t.deals)
    .set({ stage: "not_now", updatedAt: Date.now() })
    .where(and(eq(t.deals.companyId, companyId), inArray(t.deals.stage, OPEN_STAGES)));
}

/** The client says no from their page. Their link keeps working, so they can still read it and write to you. */
export async function decline(company: typeof t.companies.$inferSelect, reason: string) {
  if (paying(company.subscriptionStatus))
    throw new Problem("Your plan is active. Please write to us to make a change.");
  if (await declinedNow(company.id)) return;
  await takeBack(company.id, false);
  await log(company.id, "declined", `${company.name} said no for now`, reason || null, company.name);
  await db()
    .insert(t.tasks)
    .values({
      companyId: company.id,
      title: `${company.name} said no${reason ? `: “${reason.slice(0, 140)}”` : ""}. Write to them yourself?`,
      dueAt: Date.now(),
    });
}

/**
 * You end a deal. Everything waiting on them is taken back, their page and the shared design stop working, and
 * unsent drafts are deleted. The company, its notes, its prototype and its history stay.
 */
export async function close(companyId: string, reason: string) {
  const d = db();
  const [company] = await d.select().from(t.companies).where(eq(t.companies.id, companyId));
  if (!company) throw new Problem("That company is gone.");
  if (paying(company.subscriptionStatus))
    throw new Problem("This company is paying for a plan. Cancel the plan in Stripe first, then close the deal.");
  await takeBack(companyId, true);
  await d.delete(t.agreements).where(and(eq(t.agreements.companyId, companyId), eq(t.agreements.status, "draft")));
  await d.delete(t.quotes).where(and(eq(t.quotes.companyId, companyId), eq(t.quotes.status, "draft")));
  await d.update(t.prototypes).set({ sharedVersion: null }).where(eq(t.prototypes.companyId, companyId));
  await d.update(t.companies).set({ portalToken: null }).where(eq(t.companies.id, companyId));
  const { [companyId]: _note, ...notes } = (await readSetting<Record<string, string>>("portalNotes")) ?? {};
  await writeSetting("portalNotes", notes);
  await log(companyId, "lost", "Deal closed as lost", reason || null);
}

/** Opens a closed deal again: the newest closed deal goes back to Talking, and a no from the client is set aside. */
export async function reopen(companyId: string) {
  const d = db();
  const [deal] = await d
    .select({ id: t.deals.id })
    .from(t.deals)
    .where(and(eq(t.deals.companyId, companyId), eq(t.deals.stage, "not_now")))
    .orderBy(desc(t.deals.updatedAt))
    .limit(1);
  if (deal) await d.update(t.deals).set({ stage: "talking", updatedAt: Date.now() }).where(eq(t.deals.id, deal.id));
  await log(companyId, "reopened", "Deal reopened");
}

/** Cancels an agreement they signed but never paid for, so a changed one can be sent in its place. */
export async function cancelSigned(agreementId: string) {
  const d = db();
  const [row] = await d
    .select({ companyId: t.agreements.companyId, status: t.companies.subscriptionStatus })
    .from(t.agreements)
    .innerJoin(t.companies, eq(t.agreements.companyId, t.companies.id))
    .where(
      and(eq(t.agreements.id, agreementId), eq(t.agreements.status, "signed"), isNull(t.companies.subscriptionId)),
    );
  if (!row) throw new Problem("Only an agreement that is signed and not yet paid for can be cancelled here.");
  await d.update(t.agreements).set({ status: "withdrawn" }).where(eq(t.agreements.id, agreementId));
  await log(row.companyId, "agreement", "Signed agreement cancelled before payment");
}
