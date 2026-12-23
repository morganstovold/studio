import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { DAY } from "../lib/format.ts";
import type { Terms } from "../lib/plans.ts";
import { isWant, SITES_TARGET, stageOf, WANTS } from "../lib/portal.ts";
import { db, firstDeal, log, Problem, profile, readSetting, sha256 } from "./core.server.ts";
import * as deals from "./deals.server.ts";
import * as gmail from "./gmail.server.ts";
import { visitor } from "./guard.ts";
import { checkout, confirm, invoiceQuote, stripeReady } from "./stripe.server.ts";
import { madeOffer, signedTerms, termsByAgreement } from "./terms.server.ts";

/**
 * The client's private page. Whoever has the link is the client, so each function starts from the
 * link's token and can reach that one company only. Nothing here returns notes, scores or emails.
 */
const token = z.string().regex(/^[\w-]{43}$/);

async function companyOf(value: string) {
  const [company] = await db().select().from(t.companies).where(eq(t.companies.portalToken, value));
  if (!company) throw new Problem("This link no longer works. Please ask for a new one.");
  return company;
}

export const getPortal = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    const d = db();
    const [shared, agreements, quotes, invoices, changes, sites, liked, declined] = await Promise.all([
      d
        .select({ token: t.prototypes.token, version: t.prototypes.sharedVersion, updatedAt: t.prototypes.updatedAt })
        .from(t.prototypes)
        .where(
          and(
            eq(t.prototypes.companyId, c.id),
            isNotNull(t.prototypes.sharedVersion),
            gt(t.prototypes.expiresAt, Date.now()),
          ),
        )
        .orderBy(desc(t.prototypes.createdAt))
        .limit(1),
      d
        .select({
          id: t.agreements.id,
          title: t.agreements.title,
          plan: t.agreements.plan,
          body: t.agreements.body,
          status: t.agreements.status,
          signerName: t.agreements.signerName,
          signedAt: t.agreements.signedAt,
        })
        .from(t.agreements)
        .where(and(eq(t.agreements.companyId, c.id), inArray(t.agreements.status, ["sent", "signed"])))
        .orderBy(desc(t.agreements.createdAt)),
      d
        .select({
          id: t.quotes.id,
          title: t.quotes.title,
          scope: t.quotes.scope,
          items: t.quotes.items,
          status: t.quotes.status,
        })
        .from(t.quotes)
        .where(and(eq(t.quotes.companyId, c.id), inArray(t.quotes.status, ["sent", "accepted", "paid"])))
        .orderBy(desc(t.quotes.createdAt)),
      d
        .select({
          id: t.invoices.id,
          number: t.invoices.number,
          status: t.invoices.status,
          cents: t.invoices.cents,
          url: t.invoices.url,
          createdAt: t.invoices.createdAt,
        })
        .from(t.invoices)
        .where(eq(t.invoices.companyId, c.id))
        .orderBy(desc(t.invoices.createdAt))
        .limit(24),
      d
        .select({
          id: t.changeRequests.id,
          title: t.changeRequests.title,
          status: t.changeRequests.status,
          createdAt: t.changeRequests.createdAt,
        })
        .from(t.changeRequests)
        .where(eq(t.changeRequests.companyId, c.id))
        .orderBy(desc(t.changeRequests.createdAt))
        .limit(30),
      d
        .select({
          id: t.sites.id,
          name: t.sites.name,
          status: t.sites.status,
          domain: t.sites.domain,
          updatedAt: t.sites.updatedAt,
        })
        .from(t.sites)
        .where(eq(t.sites.companyId, c.id)),
      approval(c.id),
      deals.declinedNow(c.id),
    ]);
    const [me, google, notes] = await Promise.all([
      profile(),
      gmail.connection(),
      readSetting<Record<string, string>>("portalNotes"),
    ]);
    const kept: Record<string, Terms> = agreements.length ? await termsByAgreement(c.id) : {};
    const paying = c.subscriptionStatus === "active" || c.subscriptionStatus === "trialing";
    const signed = agreements.some((a) => a.status === "signed");
    const sent = agreements.some((a) => a.status === "sent");
    // The price is shown before an agreement only when you have set one for this company.
    // It waits until they have said the design is right, so the first visit is about the design alone.
    const offer = signed || sent || !liked ? null : await madeOffer(c.id);
    return {
      name: c.name,
      studio: me.studio,
      sender: me.sender,
      /** How to reach you directly, so the page never stands between you and them. */
      contact: { phone: me.phone || null, email: google?.email ?? null },
      /** Your own words to this client. */
      note: notes?.[c.id] ?? null,
      stage: stageOf({ prototype: !!shared[0], approved: !!liked, sent, signed, paying, sites, declined }),
      paying,
      canPay: await stripeReady(),
      prototype: shared[0] ?? null,
      /** When they said the design looks good, and what else they asked about. */
      approved: liked ? { at: liked.createdAt, wants: liked.detail } : null,
      offer: offer && forClient(offer),
      agreements: agreements.map((a) => ({ ...a, terms: kept[a.id] ? forClient(kept[a.id]!) : null })),
      quotes,
      invoices,
      changes,
      sites,
    };
  });

/** A price without the note you wrote about it, which is yours alone. */
const forClient = (terms: Terms): Terms => ({
  plan: terms.plan,
  price: terms.price,
  yearly: terms.yearly,
  setup: terms.setup,
  freeMonths: terms.freeMonths,
});

/** The last time this company said its design looks good. */
const approval = async (companyId: string) =>
  (
    await db()
      .select({ createdAt: t.events.createdAt, detail: t.events.detail })
      .from(t.events)
      .where(and(eq(t.events.companyId, companyId), eq(t.events.kind, "approved")))
      .orderBy(desc(t.events.createdAt))
      .limit(1)
  )[0];

/** They like the design. Nothing is agreed or owed: it tells you to come and talk about the plan and the price. */
export const approveDesign = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, wants: z.array(z.string().refine(isWant)).max(WANTS.length) }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    if (await approval(c.id)) return;
    const wants = WANTS.filter((want) => data.wants.includes(want.key)).map((want) => want.label);
    await log(c.id, "approved", `${c.name} said the design looks good`, wants.join(", ") || null, c.name);
    // They have answered, so this is a conversation now.
    await firstDeal(c.id, "talking");
    await db()
      .update(t.deals)
      .set({ stage: "talking", updatedAt: Date.now() })
      .where(and(eq(t.deals.companyId, c.id), inArray(t.deals.stage, ["lead", "concept", "contacted"])));
    await db()
      .insert(t.tasks)
      .values({
        companyId: c.id,
        title: `Talk plan and price with ${c.name}: they like the design${wants.length ? ` and asked about ${wants.join(", ").toLowerCase()}` : ""}`,
        dueAt: Date.now(),
      });
  });

/** They say no. It takes back what was waiting on them and tells you, so you can answer in person. */
export const declineDeal = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, reason: z.string().trim().max(1000) }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    await deals.decline(c, data.reason);
  });

const signer = { token, id: z.string(), name: z.string().trim().min(2).max(120) };

export const signAgreement = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ ...signer, email: z.email().max(200), agree: z.literal(true) }))
  .handler(async ({ data }) => {
    const { env } = await import("cloudflare:workers");
    const { signedPdf } = await import("./agreements.server.ts");
    const c = await companyOf(data.token);
    const d = db();
    const [agreement] = await d
      .select()
      .from(t.agreements)
      .where(and(eq(t.agreements.id, data.id), eq(t.agreements.companyId, c.id), eq(t.agreements.status, "sent")));
    if (!agreement) throw new Problem("This agreement has changed. Please reload the page.");
    const signedAt = Date.now();
    const request = getRequest();
    const bodyHash = await sha256(agreement.body);
    const fileKey = `agreements/${c.id}/${agreement.id}.pdf`;
    const pdf = await signedPdf(agreement.body, [
      ["Signed for", c.name],
      ["Name", data.name],
      ["Email", data.email],
      ["Time", new Date(signedAt).toISOString()],
      ["Network address", request.headers.get("cf-connecting-ip") ?? "not recorded"],
      ["Browser", (request.headers.get("user-agent") ?? "not recorded").slice(0, 200)],
      ["Agreement version", agreement.version],
      ["Text fingerprint (SHA-256)", bodyHash],
    ]);
    await env.FILES.put(fileKey, pdf, { httpMetadata: { contentType: "application/pdf" } });
    const signed = await d
      .update(t.agreements)
      .set({ status: "signed", signerName: data.name, signerEmail: data.email, signedAt, bodyHash, fileKey })
      .where(and(eq(t.agreements.id, data.id), eq(t.agreements.status, "sent")))
      .returning({ id: t.agreements.id });
    if (signed.length === 0) throw new Problem("This agreement was just signed or withdrawn. Please reload the page.");
    await log(c.id, "agreement", `${data.name} signed the agreement`, agreement.version, data.name);
  });

/** They are back from Stripe's payment page: check with Stripe now instead of waiting to be told. */
export const confirmPayment = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    await confirm(await companyOf(data.token));
  });

export const payPlan = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    const agreed = await signedTerms(c.id);
    if (!agreed) throw new Problem("Please sign the agreement first.");
    return { url: await checkout(c, agreed) };
  });

export const acceptQuote = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object(signer))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    const accepted = await db()
      .update(t.quotes)
      .set({ status: "accepted", acceptedBy: data.name, acceptedAt: Date.now() })
      .where(and(eq(t.quotes.id, data.id), eq(t.quotes.companyId, c.id), eq(t.quotes.status, "sent")))
      .returning({ title: t.quotes.title });
    if (!accepted[0]) throw new Problem("This quote has changed. Please reload the page.");
    await log(c.id, "quote", `${data.name} accepted the quote: ${accepted[0].title}`, null, data.name);
    if (!(await stripeReady())) return { url: null };
    // The yes is already saved. If Stripe fails now, the owner sees the quote waiting for an invoice.
    try {
      return { url: await invoiceQuote(data.id) };
    } catch (error) {
      console.error("quote accepted, invoice not made", error);
      return { url: null };
    }
  });

export const requestChange = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, text: z.string().trim().min(3).max(5000) }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    const d = db();
    const [recent] = await d
      .select({ n: sql<number>`count(*)` })
      .from(t.changeRequests)
      .where(
        and(
          eq(t.changeRequests.companyId, c.id),
          eq(t.changeRequests.source, "client page"),
          gt(t.changeRequests.createdAt, Date.now() - DAY),
        ),
      );
    if ((recent?.n ?? 0) >= 30) throw new Problem("That is a lot for one day. Please email us instead.");
    const title = data.text.split("\n")[0]!.slice(0, 120);
    await d.insert(t.changeRequests).values({ companyId: c.id, title, detail: data.text, source: "client page" });
    await log(c.id, "change", `Change requested: ${title}`, null, c.name);
  });

const dotless = (name: string) => name.toLowerCase().replace(/\.$/, "");

/** One public DNS question, asked of Cloudflare's resolver so the answer is what the world sees, not a local copy. */
async function dns(name: string, type: "CNAME" | "A"): Promise<string[]> {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(6000),
    });
    const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (body.Answer ?? []).filter((a) => a.type === (type === "CNAME" ? 5 : 1)).map((a) => dotless(a.data));
  } catch {
    return [];
  }
}

/** Where an address sends a visitor, without following it. Empty when it does not answer. */
async function answers(url: string): Promise<{ status: number; to: string }> {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
    return { status: res.status, to: res.headers.get("location") ?? "" };
  } catch {
    return { status: 0, to: "" };
  }
}

/**
 * Whether a client's domain is connected yet: the one record they add for `www`, their site answering there, and
 * the bare domain sending visitors on to `www`. It only reads public facts about the domain on the site's record.
 */
export const checkDomain = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, siteId: z.string().max(60) }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    const [site] = await db()
      .select({ domain: t.sites.domain, name: t.sites.name, status: t.sites.status })
      .from(t.sites)
      .where(and(eq(t.sites.id, data.siteId), eq(t.sites.companyId, c.id)));
    if (!site?.domain) throw new Problem("This site has no domain yet.");
    const www = `www.${site.domain}`;
    const [points, page, bare, plain] = await Promise.all([
      dns(www, "CNAME"),
      answers(`https://${www}/`),
      answers(`https://${site.domain}/`),
      answers(`http://${site.domain}/`),
    ]);
    const forwards = [bare, plain].some(
      (a) => a.status >= 300 && a.status < 400 && dotless(a.to).startsWith(`https://${www}`),
    );
    const up = page.status === 200;
    // The first time everything is in place, the site is live. Nobody has to remember to say so.
    if (up && forwards && site.status !== "live" && site.status !== "paused") {
      await db().update(t.sites).set({ status: "live" }).where(eq(t.sites.id, data.siteId));
      await log(c.id, "site", `Site went live: ${site.name}`, `Answering at https://${www}/`, "Domain check");
    }
    return {
      /** The `www` record: right, pointing somewhere else, or not there. */
      record: points.includes(SITES_TARGET)
        ? ("right" as const)
        : points.length
          ? ("other" as const)
          : ("none" as const),
      pointsAt: points[0] ?? null,
      /** Their site answers at www with a certificate. This follows the record by a few minutes. */
      up,
      /** The address without www sends visitors to www. */
      forwards,
    };
  });
