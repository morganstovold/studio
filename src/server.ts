/**
 * Worker entry. A few plain addresses are answered here: Google and Stripe callbacks, form messages
 * from client sites, old preview links and file downloads. TanStack Start answers everything else.
 */
import handler from "@tanstack/react-start/server-entry";
import { and, desc, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";

import { agreements, companies, sites, submissions } from "./db/schema.ts";
import { authenticate, authModeFrom } from "./lib/auth.ts";
import { HOME_URL, siteOf } from "./lib/hosts.ts";
import { tick as adsTick } from "./server/ads.server.ts";
import * as keys from "./server/connections.server.ts";
import * as content from "./server/content.server.ts";
import { APP_URL, DASH_URL, db, opened, Problem, profile, secretToken, SITE_URL } from "./server/core.server.ts";
import * as gmail from "./server/gmail.server.ts";
import { sameOrigin } from "./server/guard.ts";
import { human, intakePhoto, takeIntake } from "./server/intake.server.ts";
import {
  type GradeMessage,
  gradeBatch,
  gradeNow,
  gradeTick,
  rescoreAll,
  retireQuiet,
  setGrading,
} from "./server/prospects.server.ts";
import { siteDeployed, watchDomains } from "./server/sites.server.ts";
import { webhook } from "./server/stripe.server.ts";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST",
  "access-control-allow-headers": "content-type",
};
const text = (body: string, status: number, headers = {}) => new Response(body, { status, headers });
// Read by client sites, which are other addresses: a published row is public, and a draft needs its own token.
const json = (body: unknown) =>
  new Response(JSON.stringify(body ?? null), {
    headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" },
  });

/** A page of words for an address that has nothing behind it. */
const gone = () => html(plainPage("Page not found", "<h1>This page is no longer available.</h1>"), 404);

/**
 * `/preview/<company>`: the link to send a company. It leads to the preview of the site built for them, and says so
 * plainly when there is none. On the way it notes on their timeline that the link was opened. It is sent as a link
 * on the main address, which has no sign-in, so there it cannot tell you from them; on the studio address, where you
 * are signed in, your own look is left out.
 */
async function preview(slug: string, request: Request, auth: string, ctx: ExecutionContext): Promise<Response> {
  const [found] = await db()
    .select({ preview: sites.previewDeploy, id: companies.id, name: companies.name })
    .from(sites)
    .innerJoin(companies, eq(sites.companyId, companies.id))
    .where(and(eq(companies.slug, slug), isNotNull(sites.previewDeploy)))
    .orderBy(desc(sites.createdAt))
    .limit(1);
  if (!found?.preview) return gone();
  ctx.waitUntil(
    (async () => {
      const me = await authenticate(request, authModeFrom(auth)).catch(() => null);
      if (!me) await opened(found, "preview", request);
    })(),
  );
  // Not kept by a browser or a mail service: every look comes back through here.
  return new Response(null, { status: 302, headers: { location: found.preview.url, "cache-control": "no-store" } });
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
    // A site may add one choice of its own to the frame's form: what the message is about, or the kind of job.
    message: [
      field("message", 10_000),
      phone && `Phone: ${phone}`,
      field("subject", 120) && `About: ${field("subject", 120)}`,
      field("project", 120) && `Kind of project: ${field("project", 120)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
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
  // A photographer's delivery, one photo to a request, and the same photos back for Studio's own screens.
  const delivery = /^\/api\/shoots\/([\w-]{36})\/photos$/.exec(pathname);
  if (delivery) {
    if (!sameOrigin(request)) return text("This request did not come from Studio.", 403);
    return (await import("./server/shoots.server.ts")).takePhoto(delivery[1]!, request, url);
  }
  const shot = /^\/api\/shoots\/photo\/([\w-]{36})\/(480|1600|original)$/.exec(pathname);
  if (shot) {
    const { photoFile, sizeOf } = await import("./server/shoots.server.ts");
    return photoFile(shot[1]!, sizeOf(shot[2]!));
  }
  // The papers a photographer signs, to print: their agreement, and the release for one shoot.
  const papers = /^\/api\/(photographers|shoots)\/([\w-]{36})\/(agreement|release)\.pdf$/.exec(pathname);
  if (papers) {
    const shoots = await import("./server/shoots.server.ts");
    if (papers[1] === "photographers" && papers[3] === "agreement") return shoots.agreementPaper(papers[2]!);
    if (papers[1] === "shoots" && papers[3] === "release") return shoots.releasePaper(papers[2]!);
    return text("Not found", 404);
  }
  const album = /^\/api\/shoots\/([\w-]{36})\.zip$/.exec(pathname);
  if (album) return (await import("./server/shoots.server.ts")).shootZip(album[1]!);
  const receipt = /^\/api\/expenses\/([\w-]{36})\/receipt$/.exec(pathname);
  if (receipt) {
    const { receiptFile, takeReceipt } = await import("./server/expenses.server.ts");
    if (request.method === "GET") return receiptFile(receipt[1]!);
    if (!sameOrigin(request)) return text("This request did not come from Studio.", 403);
    return takeReceipt(receipt[1]!, request, url);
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
  /^\/($|start$|preview\/|api\/intake$|assets\/|work\/|_serverFn\/|_build\/|favicon\.(svg|png)$|apple-touch-icon\.png$|share\.png$|sitemap\.xml$|robots\.txt$|@|src\/|node_modules\/)/;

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
          // Judges every lead again once after the scoring rules change. A quick no when they have not.
          ["rescore", () => rescoreAll()],
          ["grade tick", gradeTick],
          ["domain watch", watchDomains],
          // Reads what running ads have spent and stops any that are out of money. A quick no with none running.
          ["ads", adsTick],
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
    // The two public pages, for search engines.
    if (site === "public" && pathname === "/sitemap.xml")
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[
          "/",
          "/start",
        ]
          .map((path) => `<url><loc>${HOME_URL}${path}</loc></url>`)
          .join("")}</urlset>\n`,
        { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } },
      );
    if (site === "public" && !PUBLIC.test(pathname)) {
      // The form's address typed with a slash or a capital is still the form.
      if (pathname.toLowerCase().replace(/\/+$/, "") === "/start")
        return Response.redirect(`${url.origin}/start${url.search}`, 301);
      // Only Studio's own addresses hop to the studio address. Anything else is a mistyped address, and the home
      // page is a better answer to a visitor than a sign-in wall.
      if (!/^\/(app|portal|api)(\/|$)/.test(pathname)) return Response.redirect(`${url.origin}/`, 302);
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
      // The link sent to a company to see their new site.
      const old = /^\/preview\/([\w-]{1,64})\/?$/.exec(pathname);
      if (old) return await preview(old[1]!, request, bindings.AUTH as string, ctx);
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
      // A client's own photos from a shoot, on their private page: one photo, or a whole album as a zip.
      const theirs = /^\/portal\/([\w-]{43})\/photos\/([\w-]{36})(?:\/(480|1600|original)|(\.zip))$/.exec(pathname);
      if (theirs) {
        const shoots = await import("./server/shoots.server.ts");
        return theirs[4]
          ? await shoots.clientZip(theirs[1]!, theirs[2]!, request)
          : await shoots.clientPhoto(theirs[1]!, theirs[2]!, shoots.sizeOf(theirs[3]!), request);
      }
      // Pictures in posts and galleries, as Studio's own pages show them.
      const pic = /^\/api\/media\/([\w-]{8,64})\/(\d{2,4})\.webp$/.exec(pathname);
      if (pic) return await content.pictureFile(pic[1]!, Number(pic[2]));
      // A site's page asking for a draft to preview, or (a site run on this machine) for what is published.
      if (pathname === "/api/content/draft") {
        const found = await content.draftRow(url.searchParams.get("token") ?? "");
        return found ? json(found) : text("Not found", 404);
      }
      const rows = /^\/api\/content\/([a-z0-9-]{1,40})\/(posts|albums|events|sponsors)(?:\/([a-z0-9-]{1,120}))?$/.exec(
        pathname,
      );
      if (rows) {
        const media = content.MEDIA_HERE();
        const found = await content.publishedRows(rows[1]!, rows[2] as content.Published, rows[3]);
        // A deployed site serves pictures itself, at /media. A site on this machine has none, so the pictures in the
        // text point here, as the cover and an album's photos do through `media`.
        const here = (row: Record<string, unknown>) => ({
          ...row,
          ...(typeof row.body === "string"
            ? { body: row.body.replaceAll('"/media/', `"${media}/`).replaceAll(" /media/", ` ${media}/`) }
            : {}),
          media,
        });
        return json(
          Array.isArray(found)
            ? found.map((row) => here(row as Record<string, unknown>))
            : found && here(found as Record<string, unknown>),
        );
      }
      const form = /^\/api\/submissions\/([\w-]{1,64})$/.exec(pathname);
      if (form) return await submission(form[1]!, request, ctx);
      // Morgan's assistant, reading Studio and making small changes. Locked by JARVIS_KEY.
      if (pathname === "/mcp")
        return site === "public" ? gone() : await (await import("./server/mcp.server.ts")).mcp(request);
      if (pathname === "/api/stripe/webhook" && request.method === "POST") return await webhook(request);
      // The site builder's deploy job: a note that a site was deployed. Locked by SITES_KEY.
      const siteNote = /^\/api\/sites\/([a-z0-9-]{1,40})\/deploys$/.exec(pathname);
      if (siteNote) return await siteDeployed(siteNote[1]!, request);
      // A large shoot photo, for Cloudflare's resizer only: a signed address that works for ten minutes.
      const source = /^\/api\/media\/source\/([\w-]{36})\/([\w-]{36})$/.exec(pathname);
      if (source) return await (await import("./server/shoots.server.ts")).photoSource(source[1]!, source[2]!, url);
      // The site builder reading a client's shoot: the list, one photo, and its word on which photos a site uses.
      const shootList =
        /^\/api\/sites\/([a-z0-9-]{1,40})\/shoots(?:\/(used)|\/([\w-]{36})\/(480|1600|original))?$/.exec(pathname);
      if (shootList) {
        const shoots = await import("./server/shoots.server.ts");
        if (shootList[2]) return await shoots.siteUsed(shootList[1]!, request);
        if (shootList[3])
          return await shoots.sitePhoto(shootList[1]!, shootList[3], shoots.sizeOf(shootList[4]!), request, url);
        return await shoots.siteShoots(shootList[1]!, request, url);
      }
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
