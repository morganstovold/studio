/**
 * Worker entry. A few plain addresses are answered here: prototypes, Google and Stripe callbacks,
 * form messages from client sites and file downloads. TanStack Start answers everything else.
 */
import handler from "@tanstack/react-start/server-entry";
import { env, WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { agreements, companies, prototypes, prototypeVersions, sites, submissions } from "./db/schema.ts";
import { authenticate, authModeFrom } from "./lib/auth.ts";
import { siteOf } from "./lib/hosts.ts";
import { PROTOTYPE_HEADERS, renderPrototype } from "./lib/prototype.ts";
import { claudeReady } from "./server/claude.server.ts";
import { APP_URL, DASH_URL, db, log, Problem, profile, secretToken, SITE_URL } from "./server/core.server.ts";
import * as gmail from "./server/gmail.server.ts";
import { sameOrigin } from "./server/guard.ts";
import { intakePhoto, takeIntake } from "./server/intake.server.ts";
import {
  type GradeMessage,
  gradeBatch,
  gradeNow,
  gradeTick,
  retireQuiet,
  setGrading,
} from "./server/prospects.server.ts";
import {
  build,
  type BuildJob,
  claim,
  claimJudging,
  endJudging,
  pictureKey,
  release,
  runJudging,
} from "./server/prototypes.server.ts";
import { siteDeployed, sitePhoto } from "./server/sites.server.ts";
import { webhook } from "./server/stripe.server.ts";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST",
  "access-control-allow-headers": "content-type",
};
const text = (body: string, status: number, headers = {}) => new Response(body, { status, headers });

const designs = () =>
  db()
    // The strip across the top names them the way the page does: by their everyday name when they have one.
    .select({ p: prototypes, name: sql<string>`coalesce(${companies.knownAs}, ${companies.name})` })
    .from(prototypes)
    .innerJoin(companies, eq(prototypes.companyId, companies.id));

/**
 * The design an address names. A design's own long link names that design. A company's readable name names the
 * design it is being shown: the newest one shared and still open, or failing that its newest.
 */
async function named(key: string) {
  const [own] = await designs().where(eq(prototypes.token, key));
  if (own) return own;
  const open = sql`(${prototypes.sharedVersion} is not null and ${prototypes.expiresAt} > ${Date.now()})`;
  const [theirs] = await designs()
    .where(eq(companies.slug, key))
    .orderBy(desc(open), desc(prototypes.createdAt))
    .limit(1);
  return theirs;
}

const gone = () => text("This page is no longer available.", 404);

async function prototype(url: URL, base: string, key: string, request: Request, bindings: Env): Promise<Response> {
  const row = await named(key);
  if (!row) return gone();
  const { p, name } = row;
  // The owner can look at drafts and expired pages. Nobody else can tell them from a wrong address.
  const mine = !!(await authenticate(request, authModeFrom(bindings.AUTH as string)));
  const asked = mine ? Number(url.searchParams.get("v")) : 0;
  const number = asked || (p.expiresAt > Date.now() || mine ? p.sharedVersion : null);
  if (!number && !mine) return gone();
  const [version] = await db()
    .select({ html: prototypeVersions.html })
    .from(prototypeVersions)
    .where(and(eq(prototypeVersions.prototypeId, p.id), number ? eq(prototypeVersions.number, number) : undefined))
    .orderBy(desc(prototypeVersions.number))
    .limit(1);
  if (!version) return gone();
  const html = renderPrototype(version.html, {
    by: (await profile()).sender,
    name,
    base,
    pictures: p.pictures ?? [],
  });
  return new Response(html, { headers: PROTOTYPE_HEADERS });
}

/** A picture on a prototype. The page has no identity of its own to prove, so the address is the key. */
async function picture(key: string, n: number, bindings: Env): Promise<Response> {
  const p = (await named(key))?.p;
  const stored = p && (await bindings.FILES.get(pictureKey(p.id, n)));
  if (!stored) return text("Not found", 404);
  return new Response(stored.body as BodyInit, {
    headers: {
      "content-type": stored.httpMetadata?.contentType ?? "application/octet-stream",
      // A vector drawing can carry code. Opened by itself, it may not run any.
      "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
      "cache-control": "private, max-age=86400",
    },
  });
}

/**
 * Starts a build and answers at once. The work runs as a Workflow, so it finishes whether or not a window is open.
 * Where there is no Workflow, such as a server started before one was added, it runs beside this request instead.
 */
async function startBuild(id: string, request: Request, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST") return text("Use POST", 405);
  if (!sameOrigin(request)) return text("This request did not come from Studio.", 403);
  const asked = (await request.json()) as { request?: unknown; fresh?: unknown; resume?: unknown };
  let began: number;
  try {
    began = await claim(id);
  } catch (error) {
    if (error instanceof Problem) return text(error.message, 409);
    throw error;
  }
  const job: BuildJob = {
    id,
    request: typeof asked.request === "string" ? asked.request.trim().slice(0, 4000) : "",
    fresh: asked.fresh === true,
    resume: asked.resume === true,
    began,
  };
  const builds = (env as unknown as { BUILDS?: Workflow<BuildJob> }).BUILDS;
  try {
    if (builds) await builds.create({ params: job });
    else ctx.waitUntil(build(job).catch((error: unknown) => console.error("prototype", error)));
  } catch (error) {
    console.error("prototype workflow", error);
    await release(id, began);
    return text("The work could not be started. Please try again.", 500);
  }
  return Response.json({ began }, { headers: { "cache-control": "no-store" } });
}

/** Shows a version to the judges and answers at once. Runs like a build, so it survives a closed window. */
async function startJudging(id: string, request: Request, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST") return text("Use POST", 405);
  if (!sameOrigin(request)) return text("This request did not come from Studio.", 403);
  const asked = (await request.json()) as { version?: unknown };
  if (typeof asked.version !== "number" || !Number.isInteger(asked.version)) return text("Which version?", 400);
  if (!(await claudeReady())) return text("Claude is not connected. Connect it in Settings.", 409);
  let began: number;
  try {
    began = await claimJudging(id, asked.version);
  } catch (error) {
    if (error instanceof Problem) return text(error.message, 409);
    throw error;
  }
  const job: BuildJob = { id, request: "", fresh: false, resume: false, began, judge: asked.version };
  const builds = (env as unknown as { BUILDS?: Workflow<BuildJob> }).BUILDS;
  try {
    if (builds) await builds.create({ params: job });
    else ctx.waitUntil(runJudging(id, asked.version));
  } catch (error) {
    console.error("judging workflow", error);
    await endJudging(id, "It could not be started.");
    return text("The judging could not be started. Please try again.", 500);
  }
  return Response.json({ began }, { headers: { "cache-control": "no-store" } });
}

/** One prototype version, made from start to finish. See `startBuild`. */
export class PrototypeBuild extends WorkflowEntrypoint<Env, BuildJob> {
  override async run(event: WorkflowEvent<BuildJob>, step: WorkflowStep) {
    // One step, tried once. A second try would pay Claude again for the same page.
    const job = event.payload;
    if (job.judge !== undefined) {
      const version = job.judge;
      await step.do("judge", { retries: { limit: 0, delay: 1000 }, timeout: "10 minutes" }, async () => {
        await runJudging(job.id, version);
      });
      return;
    }
    await step.do("build", { retries: { limit: 0, delay: 1000 }, timeout: "30 minutes" }, async () => {
      await build(job);
    });
  }
}

/** A message from a client site's form. The key only says which site it came from; it is not a secret. */
async function submission(key: string, request: Request, ctx: ExecutionContext): Promise<Response> {
  if (request.method === "OPTIONS") return text("", 204, CORS);
  if (request.method !== "POST") return text("Use POST", 405, CORS);
  if (Number(request.headers.get("content-length") ?? 0) > 20_000) return text("Too long", 413, CORS);
  const [site] = await db().select().from(sites).where(eq(sites.submissionKey, key));
  if (!site) return text("Unknown site", 404, CORS);
  const raw = await request.text();
  if (raw.length > 20_000) return text("Too long", 413, CORS);
  let fields: Record<string, unknown>;
  try {
    fields = (request.headers.get("content-type") ?? "").includes("json")
      ? JSON.parse(raw)
      : Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return text("Unreadable message", 400, CORS);
  }
  const field = (name: string, max: number) =>
    typeof fields[name] === "string" ? (fields[name] as string).trim().slice(0, max) : "";
  // "company_url" is a hidden field people never see. Only bots fill it in.
  if (field("company_url", 10)) return text("ok", 200, CORS);
  const message = { name: field("name", 200), email: field("email", 200), message: field("message", 10_000) };
  if (!message.message) return text("Write a message first", 400, CORS);
  const [recent] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(submissions)
    .where(and(eq(submissions.siteId, site.id), gt(submissions.createdAt, Date.now() - 3_600_000)));
  if ((recent?.n ?? 0) >= 40) return text("Too many messages. Try again later.", 429, CORS);

  await db()
    .insert(submissions)
    .values({ siteId: site.id, ...message });
  ctx.waitUntil(
    (async () => {
      await log(
        site.companyId,
        "form",
        `${message.name || "Someone"} sent a message through ${site.name}`,
        message.message.slice(0, 200),
        message.name || "Visitor",
      );
      if (!site.notifyEmail || !(await gmail.connection())) return;
      await gmail.send({
        to: site.notifyEmail,
        fromName: (await profile()).studio,
        subject: `New message from ${site.name}`,
        body: `From: ${message.name || "No name"} <${message.email || "no email"}>\n\n${message.message}\n\n--\nSent through the form on your website. Reply to the person directly at the address above.`,
      });
    })().catch((error: unknown) => console.error("form alert", error)),
  );
  return text("ok", 200, CORS);
}

const STATE = "studio_google_state";

async function owned(url: URL, request: Request, bindings: Env, ctx: ExecutionContext): Promise<Response> {
  if (!(await authenticate(request, authModeFrom(bindings.AUTH as string)))) return text("Please sign in.", 403);
  const { pathname } = url;

  const making = /^\/api\/prototypes\/([\w-]+)\/build$/.exec(pathname);
  if (making) return startBuild(making[1]!, request, ctx);
  const judging = /^\/api\/prototypes\/([\w-]+)\/judge$/.exec(pathname);
  if (judging) return startJudging(judging[1]!, request, ctx);
  if (pathname === "/api/grading") {
    if (request.method !== "POST") return text("Use POST", 405);
    if (!sameOrigin(request)) return text("This request did not come from Studio.", 403);
    const asked = (await request.json()) as { on?: unknown };
    await setGrading(asked.on === true);
    // It starts at once and carries on by itself. The schedule takes over from here.
    if (asked.on === true) ctx.waitUntil(gradeNow().catch((error: unknown) => console.error("grading", error)));
    return text("ok", 200);
  }
  if (pathname === "/api/google/start") {
    if (!(await gmail.googleReady()))
      return Response.redirect(
        `${DASH_URL("/settings")}?tab=connections&problem=${encodeURIComponent("Add the Google client ID and secret first.")}`,
        302,
      );
    const state = secretToken();
    const secure = APP_URL().startsWith("https:") ? "; Secure" : "";
    return new Response(null, {
      status: 302,
      headers: {
        location: await gmail.consentUrl(state),
        "set-cookie": `${STATE}=${state}; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
      },
    });
  }
  if (pathname === "/api/google/callback") {
    const sent = new RegExp(`(?:^|;\\s*)${STATE}=([\\w-]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
    const code = url.searchParams.get("code");
    let problem = "";
    if (!sent || sent !== url.searchParams.get("state") || !code)
      problem = "Gmail was not connected. Please try again.";
    else {
      try {
        await gmail.connect(code);
      } catch (error) {
        if (!(error instanceof Problem)) console.error(error);
        problem = error instanceof Problem ? error.message : "Gmail could not be connected.";
      }
    }
    return Response.redirect(
      `${DASH_URL("/settings")}?tab=connections${problem ? `&problem=${encodeURIComponent(problem)}` : ""}`,
      302,
    );
  }
  const photo = /^\/api\/intake\/([\w-]{36})\/(\d)$/.exec(pathname); // by enquiry, not by company
  if (photo) return intakePhoto(photo[1]!, Number(photo[2]));
  const file = /^\/api\/agreement\/([\w-]+)$/.exec(pathname);
  if (file) {
    const [found] = await db()
      .select({ agreement: agreements, company: companies.name })
      .from(agreements)
      .innerJoin(companies, eq(agreements.companyId, companies.id))
      .where(eq(agreements.id, file[1]!));
    const { agreementFile } = await import("./server/agreements.server.ts");
    return (found && (await agreementFile(found.agreement, found.company, bindings.FILES))) ?? text("Not found", 404);
  }
  const attached = /^\/api\/attachment\/([\w-]+)\/([\w-]+)$/.exec(pathname);
  if (attached) {
    const bytes = await gmail.attachment(attached[1]!, attached[2]!);
    const name = (url.searchParams.get("name") ?? "attachment").replace(/[^\w. -]/g, "_");
    // Always a download, never shown here: an attachment is a stranger's file.
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="${name}"`,
        "x-content-type-options": "nosniff",
      },
    });
  }
  return text("Not found", 404);
}

/** What the main address answers: the page, its form, and the files and calls the page itself makes. */
const PUBLIC =
  /^\/($|start$|preview\/|api\/intake$|assets\/|work\/|_serverFn\/|_build\/|favicon\.(svg|png)$|apple-touch-icon\.png$|robots\.txt$|@|src\/|node_modules\/)/;

export default {
  /** Websites handed out for grading. See `gradeBatch`. */
  async queue(batch: MessageBatch<GradeMessage>) {
    await gradeBatch(batch);
  },
  async scheduled(_controller, _env, ctx) {
    ctx.waitUntil(
      (async () => {
        if (await gmail.connection()) await gmail.sync();
        await retireQuiet();
        await gradeTick();
      })().catch((error: unknown) => console.error("mail check", error)),
    );
  },
  async fetch(request, bindings, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const site = siteOf(url.host, new URL(SITE_URL()).host);
    // The main address is the public page and its form. Everything else lives on the studio address.
    // "www" is the same place; one address keeps links and search results in one piece.
    if (url.hostname.startsWith("www.") && site === "public")
      return Response.redirect(`${SITE_URL()}${pathname}${url.search}`, 301);
    // Browsers ask for this on their own; there is one drawing, so send them to it.
    if (pathname === "/favicon.ico") return Response.redirect(`${url.origin}/favicon.png`, 301);
    // The old portfolio had its form at /contact; links to it should land on the new one.
    if (site === "public" && /^\/contact\/?$/.test(pathname)) return Response.redirect(`${url.origin}/start`, 301);
    if (site === "public" && !PUBLIC.test(pathname)) {
      const screen = pathname === "/app" || pathname.startsWith("/app/");
      const there = screen ? DASH_URL(pathname.slice(4) || "/") : `${APP_URL()}${pathname}`;
      return Response.redirect(`${there}${url.search}`, 302);
    }
    // Outreach used to be a page of its own. Its work is on each company's page now.
    if (site !== "public" && /^(\/app)?\/outreach\/?$/.test(pathname))
      return Response.redirect(`${url.origin}${site === "studio" ? "" : "/app"}/companies`, 302);
    // An old bookmark from when the dashboard sat under /app.
    if (site === "studio" && (pathname === "/app" || pathname.startsWith("/app/")))
      return Response.redirect(`${url.origin}${pathname.slice(4) || "/"}${url.search}`, 301);
    try {
      // A preview answers to its design's long link under /c, and to the company's readable name under /preview.
      const page = /^(\/(?:c\/([\w-]{43})|preview\/([\w-]{1,64})))$/.exec(pathname);
      if (page) return await prototype(url, page[1]!, (page[2] ?? page[3])!, request, bindings);
      const image = /^\/(?:c\/([\w-]{43})|preview\/([\w-]{1,64}))\/i\/(\d{1,2})$/.exec(pathname);
      if (image) return await picture((image[1] ?? image[2])!, Number(image[3]), bindings);
      // A client's own copy of their agreement, from their private page. The page's secret link is the key.
      const copy = /^\/portal\/([\w-]{20,64})\/agreement\/([\w-]+)$/.exec(pathname);
      if (copy) {
        const [found] = await db()
          .select({ agreement: agreements, company: companies.name })
          .from(agreements)
          .innerJoin(companies, eq(agreements.companyId, companies.id))
          .where(
            and(
              eq(companies.portalToken, copy[1]!),
              eq(agreements.id, copy[2]!),
              inArray(agreements.status, ["sent", "signed"]),
            ),
          );
        const { agreementFile } = await import("./server/agreements.server.ts");
        return (
          (found && (await agreementFile(found.agreement, found.company, bindings.FILES))) ?? text("Not found", 404)
        );
      }
      const form = /^\/api\/submissions\/(\w{32})$/.exec(pathname);
      if (form) return await submission(form[1]!, request, ctx);
      if (pathname === "/api/stripe/webhook" && request.method === "POST") return await webhook(request);
      // The site builder's deploy job: a site's photos, and a note that it was deployed. Locked by SITES_KEY.
      const sitePicture = /^\/api\/sites\/([a-z0-9-]{1,40})\/photos\/([\w.-]{1,130})$/.exec(pathname);
      if (sitePicture) return await sitePhoto(sitePicture[1]!, sitePicture[2]!, request, bindings.FILES);
      const siteNote = /^\/api\/sites\/([a-z0-9-]{1,40})\/deploys$/.exec(pathname);
      if (siteNote) return await siteDeployed(siteNote[1]!, request);
      // The enquiry form is on the public page only.
      if (pathname === "/api/intake")
        return site === "studio" ? text("Not found", 404) : await takeIntake(request, ctx);
      if (pathname.startsWith("/api/")) return await owned(url, request, bindings, ctx);
    } catch (error) {
      if (error instanceof Problem) return text(error.message, 400);
      console.error(error);
      return text("Something went wrong.", 500);
    }
    const response = await handler.fetch(request);
    const secured = new Response(response.body, response);
    secured.headers.set("x-frame-options", "DENY");
    secured.headers.set("x-content-type-options", "nosniff");
    secured.headers.set("referrer-policy", "no-referrer");
    // Only the front page is for search engines. Everything else says so in a header, which holds even for
    // pages that are drawn in the browser.
    if (site === "studio" || (pathname !== "/" && pathname !== "/start"))
      secured.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
    return secured;
  },
} satisfies ExportedHandler<Env, GradeMessage>;
