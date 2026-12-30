import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { adTermsText, stepProblem } from "../lib/ads.ts";
import { DAY } from "../lib/format.ts";
import { isIntro, type Terms } from "../lib/plans.ts";
import { isWant, stageOf, WANTS } from "../lib/portal.ts";
import * as ads from "./ads.server.ts";
import { contentSite } from "./content.server.ts";
import { db, firstDeal, log, opened, Problem, profile, readSetting, settleTasks, sha256 } from "./core.server.ts";
import * as deals from "./deals.server.ts";
import * as gmail from "./gmail.server.ts";
import { visitor } from "./guard.ts";
import { actor, companyByToken, firstOwner, locked, SIGN_IN, staySignedIn } from "./members.server.ts";
import { clientAlbums } from "./shoots.server.ts";
import { domainState, incidentHistory, visitors } from "./sites.server.ts";
import {
  adsCheckout,
  billingPage,
  checkout,
  confirm,
  confirmAds,
  continued,
  continuePage,
  endIntro,
  invoiceQuote,
  startIntro,
  stripeReady,
} from "./stripe.server.ts";
import { madeOffer, signedTerms, termsByAgreement } from "./terms.server.ts";

/**
 * The client's private page. Whoever has the link is the client, so each function starts from the
 * link's token and can reach that one company only. Nothing here returns notes, scores or emails.
 */
const token = z.string().regex(/^[\w-]{43}$/);

/** The company this page is for, once whoever is asking may see it. A client's page asks for sign-in first. */
const companyOf = async (value: string) => (await actor(value)).company;
/** For what only an owner decides: the agreement, quotes, payment, billing. An editor is turned away. */
const accountOf = async (value: string) => (await actor(value, "account")).company;

export const getPortal = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    // A client's page asks for sign-in. Until someone has, it says whose page it is and nothing more.
    const who = await actor(data.token).catch(async (error: unknown) => {
      if (!(error instanceof Problem) || error.message !== SIGN_IN) throw error;
      return null;
    });
    if (!who) {
      const company = await companyByToken(data.token);
      return { locked: true as const, name: company.name, studio: (await profile()).studio };
    }
    const c = who.company;
    // Someone with only the link, so not you and not a client who signed in: a company looking at what you sent.
    if (who.role === "link") await opened(c, "page", getRequest());
    const d = db();
    const [agreements, quotes, invoices, changes, sites, liked, declined] = await Promise.all([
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
          fullCents: t.invoices.fullCents,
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
          previewDeploy: t.sites.previewDeploy,
          health: t.sites.health,
          downSince: t.sites.downSince,
          updatedAt: t.sites.updatedAt,
        })
        .from(t.sites)
        .where(eq(t.sites.companyId, c.id)),
      approval(c.id),
      deals.declinedNow(c.id),
    ]);
    // Each time their own domain was updated: the history a client sees. Previews and failures are ours alone.
    const updates = sites.length
      ? await d
          .select({ id: t.siteDeploys.id, at: t.siteDeploys.endedAt, pages: t.siteDeploys.pages })
          .from(t.siteDeploys)
          .where(
            and(
              inArray(
                t.siteDeploys.siteId,
                sites.map((site) => site.id),
              ),
              eq(t.siteDeploys.stage, "live"),
              eq(t.siteDeploys.status, "passed"),
            ),
          )
          .orderBy(desc(t.siteDeploys.startedAt))
          .limit(12)
      : [];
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
    const withContent = await contentSite(c.id);
    // An editor writes for the site. The agreement, quotes and invoices are not theirs to read.
    const editor = who.role === "editor";
    if (editor) {
      agreements.length = 0;
      quotes.length = 0;
      invoices.length = 0;
    }
    return {
      locked: false as const,
      /** Who is looking: a signed-in person, you, or whoever has the link. */
      me: { name: who.name, role: who.role },
      /** Whether this page now asks for sign-in, so the link alone no longer opens it. */
      signIn: await locked(c),
      /** The blog, gallery, events and sponsors their site has, which decides what the page offers to edit. */
      content: withContent && {
        posts: !!withContent.content.posts,
        albums: !!withContent.content.albums,
        events: !!withContent.content.events,
        sponsors: !!withContent.content.sponsors,
      },
      /** How many albums of photos from their shoots are on this page for them. */
      albums: (await clientAlbums(who)).length,
      name: c.name,
      studio: me.studio,
      sender: me.sender,
      /** How to reach you directly, so the page never stands between you and them. */
      contact: { phone: me.phone || null, email: google?.email ?? null },
      /** Your own words to this client. */
      note: notes?.[c.id] ?? null,
      stage: stageOf({
        preview: sites.some((site) => site.previewDeploy),
        approved: !!liked,
        sent,
        signed,
        paying,
        sites,
        declined,
      }),
      paying,
      canPay: await stripeReady(),
      /** When they said the design looks good, and what else they asked about. */
      approved: liked ? { at: liked.createdAt, wants: liked.detail } : null,
      offer: offer && forClient(offer),
      agreements: agreements.map((a) => ({ ...a, terms: kept[a.id] ? forClient(kept[a.id]!) : null })),
      quotes,
      invoices,
      changes,
      /** Each site with the address of its preview, and its last check without our own notes on any problem. */
      sites: sites.map(({ previewDeploy, health, ...site }) => ({
        ...site,
        preview: previewDeploy?.url ?? null,
        health: health && { ...health, problem: health.problem && { ...health.problem, detail: "" } },
      })),
      updates,
      /** Problems their site has had, without our own notes on them. */
      incidents: (
        await incidentHistory(
          sites.map((site) => site.id),
          90,
        )
      ).map(({ id, cause, severity, startedAt, endedAt }) => ({ id, cause, severity, startedAt, endedAt })),
      /** Stripe holds a customer for them, so its own billing page can be opened. */
      canManageBilling: !!c.stripeCustomerId,
      /** When their free months end, while they have not yet chosen to continue. */
      introEndsAt: paying ? c.introEndsAt : null,
      firstChargeAt: paying && c.firstChargeAt && c.firstChargeAt > Date.now() ? c.firstChargeAt : null,
      /** Their advertising, once you have started setting it up. Owners only: it is an agreement and a payment. */
      ads: editor ? null : await adsForClient(c, me.studio),
      /** A payment that did not go through, or a plan that has ended. Nothing when all is well. */
      billing:
        c.subscriptionStatus === "past_due" || c.subscriptionStatus === "unpaid"
          ? ("late" as const)
          : c.subscriptionStatus === "canceled"
            ? ("ended" as const)
            : null,
    };
  });

/** A price without the note you wrote about it, which is yours alone. */
const forClient = (terms: Terms): Terms => ({
  plan: terms.plan,
  price: terms.price,
  yearly: terms.yearly,
  setup: terms.setup,
  freeMonths: terms.freeMonths,
  intro: terms.intro,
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
    await log(c.id, "approved", `${c.name} said their new site looks right`, wants.join(", ") || null, c.name);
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
        title: `Talk plan and price with ${c.name}: they like the site${wants.length ? ` and asked about ${wants.join(", ").toLowerCase()}` : ""}`,
        dueAt: Date.now(),
      });
  });

/** They say no. It takes back what was waiting on them and tells you, so you can answer in person. */
export const declineDeal = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, reason: z.string().trim().max(1000) }))
  .handler(async ({ data }) => {
    const c = await accountOf(data.token);
    await deals.decline(c, data.reason);
  });

const signer = { token, id: z.string(), name: z.string().trim().min(2).max(120) };

export const signAgreement = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ ...signer, email: z.email().max(200), agree: z.literal(true) }))
  .handler(async ({ data }) => {
    const { env } = await import("cloudflare:workers");
    const { signedPdf } = await import("./agreements.server.ts");
    const c = await accountOf(data.token);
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
    // Whoever signs is the account's first owner: the one who can sign in, and give others a place.
    await firstOwner(c, data.name, data.email);
    await settleTasks(c.id, "Talk plan and price with ");
    await db()
      .insert(t.tasks)
      .values({
        companyId: c.id,
        title: `${c.name} signed. Check they start the plan on their page`,
        dueAt: Date.now() + 2 * 86_400_000,
      });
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
    const c = await accountOf(data.token);
    const agreed = await signedTerms(c.id);
    if (!agreed) throw new Problem("Please sign the agreement first.");
    // An introductory offer starts without a card, so there is no payment page to visit. It is given once.
    if (isIntro(agreed) && !c.subscriptionId) {
      await startIntro(c, agreed);
      await staySignedIn(c.id);
      return { url: null };
    }
    return { url: await checkout(c, agreed) };
  });

/** Stripe's page for adding a card, which is how a client on free months chooses to continue. */
export const continuePlan = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => ({ url: await continuePage(await accountOf(data.token)) }));

/** They are back from adding a card: carry the plan on now instead of waiting for Stripe to say so. */
export const confirmContinue = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, session: z.string().max(200) }))
  .handler(async ({ data }) => {
    await continued(await companyOf(data.token), data.session);
  });

export const endFreeMonths = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    const c = await accountOf(data.token);
    await endIntro(c);
    await log(c.id, "billing", "Ended their free months from the client page");
  });

export const acceptQuote = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object(signer))
  .handler(async ({ data }) => {
    const c = await accountOf(data.token);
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
    // A long first line is cut at a word and marked, so their own request never reads as broken off mid-word.
    const first = data.text.split("\n")[0]!;
    const title = first.length <= 120 ? first : `${first.slice(0, 118).replace(/\s+\S*$/, "")}…`;
    await d.insert(t.changeRequests).values({ companyId: c.id, title, detail: data.text, source: "client page" });
    await log(c.id, "change", `Change requested: ${title}`, null, c.name);
  });

/** Who visited their own site. Only their live address, never the preview. */
export const siteVisitors = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token, siteId: z.string().max(60), days: z.number().int().min(1).max(90) }))
  .handler(async ({ data }) => {
    const c = await companyOf(data.token);
    const [site] = await db()
      .select({ domain: t.sites.domain })
      .from(t.sites)
      .where(and(eq(t.sites.id, data.siteId), eq(t.sites.companyId, c.id)));
    if (!site?.domain) throw new Problem("That site is not on this page.");
    return visitors(`www.${site.domain}`, data.days);
  });

/** Opens Stripe's own billing page for them: card, past payments, cancelling. */
export const manageBilling = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => ({ url: await billingPage(await accountOf(data.token)) }));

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
      .select({ id: t.sites.id })
      .from(t.sites)
      .where(and(eq(t.sites.id, data.siteId), eq(t.sites.companyId, c.id)));
    if (!site) throw new Problem("That site is not on this page.");
    return domainState(data.siteId);
  });

// ── Advertising ──────────────────────────────────────────────────────────────────────────────────

/** The client's advertising account, for a step that needs you to have started the onboarding. */
async function adsFor(companyId: string): Promise<ads.Account> {
  const account = await ads.accountOf(companyId);
  if (!account?.offeredAt) throw new Problem("Advertising has not been set up for you yet.");
  return account;
}

/** What a client sees of their advertising: the terms, their own steps, and where things stand. */
async function adsForClient(c: { id: string; name: string }, studio: string) {
  const all = await ads.adsOf(c.id);
  if (!all?.account.offeredAt) return null;
  const a = all.account;
  return {
    status: a.status,
    budget: a.budget,
    fee: all.fee,
    charge: all.charge,
    /** The terms as they would agree to them now, or exactly as they did. */
    terms: a.agreedText ? a.agreedText.split("\n\n") : adTermsText(c.name, studio, a),
    agreed: a.agreedAt ? { at: a.agreedAt, name: a.agreedName } : null,
    brief: a.brief ?? null,
    /** They have been through the payment page. The money arrives a few days later. */
    paying: !!a.subscriptionId,
    late: a.subscriptionStatus === "past_due" || a.subscriptionStatus === "unpaid",
    fundedAt: a.fundedAt,
    launchedAt: a.launchedAt,
    paused: a.status === "paused" ? a.pausedWhy : null,
    /** What is left of what they paid, for ads still to run. */
    balance: all.balance,
    steps: all.steps.map(({ key, who, label, done, open }) => ({ key, who, label, done, open })),
  };
}

export const agreeAds = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(
    z.object({
      token,
      name: z.string().trim().min(2).max(120),
      email: z.email().max(200),
      agree: z.literal(true),
      /** The monthly amount shown on the page they read. */
      charge: z.number().int().positive(),
    }),
  )
  .handler(async ({ data }) => {
    const c = await accountOf(data.token);
    await ads.agree(
      await adsFor(c.id),
      c.name,
      (await profile()).studio,
      {
        name: data.name,
        email: data.email,
        ip: getRequest().headers.get("cf-connecting-ip"),
        agent: getRequest().headers.get("user-agent"),
      },
      data.charge,
    );
  });

export const saveAdBrief = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(
    z.object({
      token,
      services: z.string().trim().max(2000),
      area: z.string().trim().max(500),
      phone: z.string().trim().max(40),
      notes: z.string().trim().max(2000),
    }),
  )
  .handler(async ({ data: { token: value, ...brief } }) => {
    const who = await actor(value, "account");
    await ads.saveBrief(await adsFor(who.company.id), brief, who.name);
  });

export const payAds = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    const c = await accountOf(data.token);
    const account = await adsFor(c.id);
    const problem = stepProblem(ads.progressOf(account), "pay");
    if (problem) throw new Problem(problem);
    return { url: await adsCheckout(c, account) };
  });

/** They are back from Stripe's payment page: check with Stripe now instead of waiting to be told. */
export const confirmAdPayment = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    const c = await accountOf(data.token);
    await confirmAds(c, await adsFor(c.id));
  });
