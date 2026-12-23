/**
 * Worker entry. A few plain addresses are answered here: prototypes, Google and Stripe callbacks,
 * form messages from client sites and file downloads. TanStack Start answers everything else.
 */
import handler from "@tanstack/react-start/server-entry";
import { env, WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { and, desc, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";

import { agreements, companies, prototypes, prototypeVersions, sites, submissions } from "./db/schema.ts";
import { authenticate, authModeFrom } from "./lib/auth.ts";
import { siteOf } from "./lib/hosts.ts";
import { PROTOTYPE_HEADERS, renderPrototype } from "./lib/prototype.ts";
import { claudeReady } from "./server/claude.server.ts";
import * as keys from "./server/connections.server.ts";
import { APP_URL, DASH_URL, db, Problem, profile, secretToken, SITE_URL } from "./server/core.server.ts";
import * as gmail from "./server/gmail.server.ts";
import { sameOrigin } from "./server/guard.ts";
import { human, intakePhoto, takeIntake } from "./server/intake.server.ts";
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
import { siteDeployed, watchDomains } from "./server/sites.server.ts";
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
  // Once the real site's preview has been looked at and switched on, a link sent earlier opens it instead of the
  // early design. Asking for a version by number still shows the design.
  if (!asked) {
    const [site] = await db()
      .select({ preview: sites.previewDeploy })
      .from(sites)
      .where(and(eq(sites.companyId, p.companyId), eq(sites.replacesDesign, true), isNotNull(sites.previewDeploy)))
      .limit(1);
    if (site?.preview) return Response.redirect(site.preview.url, 302);
  }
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

const originOf = (address: string) => (URL.canParse(address) ? new URL(address).origin : "");
const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
const plainPage = (title: string, body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:1.0625rem/1.6 system-ui,sans-serif;color:#1c1c1c;background:#faf9f6}main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.375rem;margin:0 0 .5rem}p{margin:.5rem 0;color:#555}a{color:inherit}</style><main>${body}</main></html>`;

/** The fields a frame form may send. Anything else is dropped before the message is sent again. */
const FORM_FIELDS = ["name", "email", "phone", "message", "next", "page", "seen", "company_url"];

/**
 * Shown for a second or two between a site's form and its thank-you page. It holds the message, asks Cloudflare
 * whether a person is here, and posts the message again with the answer. It is served from Studio's own address,
 * which the Turnstile widget already covers, so a client's domain never has to be added anywhere.
 */
function checkingPage(siteName: string, action: string, fields: Record<string, unknown>, siteKey: string): string {
  const kept = FORM_FIELDS.filter((name) => typeof fields[name] === "string")
    .map((name) => `<input type="hidden" name="${name}" value="${escape((fields[name] as string).slice(0, 10_000))}">`)
    .join("");
  return plainPage(
    `Sending your message to ${siteName}`,
    `<h1>Sending your message</h1><p id="say">One moment.</p>
<form id="f" method="post" action="${escape(action)}">${kept}<div id="check"></div></form>
<noscript><p>This step needs JavaScript. Please call or email ${escape(siteName)} instead.</p></noscript>
<script>
function failed(){document.querySelector("h1").textContent="Your message was not sent";document.getElementById("say").innerHTML='We could not confirm that a person sent it. Please <a href="javascript:history.back()">go back</a> and try again, or call or email instead.'}
function ready(){turnstile.render("#check",{sitekey:${JSON.stringify(siteKey)},callback:function(){document.getElementById("f").submit()},"error-callback":failed,"timeout-callback":failed})}
setTimeout(function(){if(!document.querySelector('[name="cf-turnstile-response"]')||!document.querySelector('[name="cf-turnstile-response"]').value)failed()},20000);
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ready" async defer onerror="failed()"></script>`,
  );
}

const notSentPage = (siteName: string, next: string) =>
  plainPage(
    "Your message was not sent",
    `<h1>Your message was not sent</h1><p>We could not confirm that a person sent it. Please go back and try again, or call or email ${escape(siteName)} instead.</p>${next ? `<p><a href="${escape(new URL("/", next).href)}">Back to the site</a></p>` : ""}`,
  );

/** A message from a client site's form. The key only says which site it came from; it is not a secret. */
async function submission(key: string, request: Request, ctx: ExecutionContext): Promise<Response> {
  if (request.method === "OPTIONS") return text("", 204, CORS);
  if (request.method !== "POST") return text("Use POST", 405, CORS);
  if (Number(request.headers.get("content-length") ?? 0) > 20_000) return text("Too long", 413, CORS);
  // A site built from the frame is known by its slug; a form pasted by hand carries the site's key.
  const [site] = await db()
    .select()
    .from(sites)
    .where(or(eq(sites.submissionKey, key), eq(sites.slug, key)));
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
  // The frame's form names the page to show afterwards. Only a page of this site is accepted.
  const next = field("next", 300);
  const own = [
    site.previewDeploy?.url,
    site.liveDeploy?.url,
    site.domain && `https://${site.domain}`,
    site.domain && `https://www.${site.domain}`,
  ]
    .filter((one): one is string => !!one)
    .map((one) => new URL(one).origin);
  const done = () =>
    next && URL.canParse(next) && own.includes(new URL(next).origin)
      ? Response.redirect(next, 303)
      : text("ok", 200, CORS);
  if (field("company_url", 10)) return done();
  // A frame form sends "seen", the moment it was drawn. Those messages must come with Cloudflare's answer that a
  // person sent them. The form itself carries no check, so it works on any address the site is served at: the first
  // post gets a short page from Studio that asks Cloudflare and sends the same message again with the answer.
  if ("seen" in fields && (await keys.has("turnstileSecret"))) {
    const answer = fields["cf-turnstile-response"];
    if (typeof answer !== "string" || !answer)
      return html(
        checkingPage(site.name, new URL(request.url).pathname, fields, await keys.credential("turnstileSite")),
      );
    if (!(await human(answer, request)))
      return html(notSentPage(site.name, next && own.includes(originOf(next)) ? next : ""), 403);
  }
  const phone = field("phone", 40);
  const message = {
    name: field("name", 200),
    email: field("email", 200),
    message: [field("message", 10_000), phone && `Phone: ${phone}`].filter(Boolean).join("\n\n"),
  };
  if (!field("message", 10_000)) return text("Write a message first", 400, CORS);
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
      if (!site.notifyEmail || !(await gmail.connection())) return;
      await gmail.send({
        to: site.notifyEmail,
        fromName: (await profile()).studio,
        subject: `New message from ${site.name}`,
        body: `From: ${message.name || "No name"} <${message.email || "no email"}>\n\n${message.message}\n\n--\nSent through the form on your website. Reply to the person directly at the address above.`,
      });
    })().catch((error: unknown) => console.error("form alert", error)),
  );
  return done();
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
        // Each job stands alone: a failed mail check must not stop the sites being watched.
        const jobs: [string, () => Promise<unknown>][] = [
          ["mail check", async () => (await gmail.connection()) && (await gmail.sync())],
          ["retire quiet", retireQuiet],
          ["grade tick", gradeTick],
          ["domain watch", watchDomains],
        ];
        for (const [name, job] of jobs) await job().catch((error: unknown) => console.error(name, error));
      })(),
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
      const form = /^\/api\/submissions\/([\w-]{1,64})$/.exec(pathname);
      if (form) return await submission(form[1]!, request, ctx);
      if (pathname === "/api/stripe/webhook" && request.method === "POST") return await webhook(request);
      // The site builder's deploy job: a note that a site was deployed. Locked by SITES_KEY.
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
