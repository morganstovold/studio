/**
 * What the site builder's repository may tell Studio: that a site was deployed.
 *
 * The address is open to the internet, because GitHub's machines cannot sign in. So it is locked with SITES_KEY, a
 * long secret held here and in the repository's secrets and nowhere else. With no key set it answers "not found".
 * A deploy note can only change the few fields that describe a deploy.
 */
import { env } from "cloudflare:workers";
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import {
  companies,
  type SiteDeploy,
  type SiteHealth,
  type SiteProblem,
  siteDeploys,
  siteIncidents,
  sites,
  tasks,
} from "../db/schema.ts";
import { guideFor, SITES_TARGET } from "../lib/portal.ts";
import { PAGE_PATH } from "../lib/slugs.ts";
import { db, log, Problem, settleTasks } from "./core.server.ts";
import { tellJarvis } from "./jarvis.server.ts";

const text = (body: string, status: number) => new Response(body, { status });
const key = () => (env as { SITES_KEY?: string }).SITES_KEY ?? "";
const encoder = new TextEncoder();

/** Compares two strings in the same time whatever they hold, so the answer leaks nothing about the secret. */
export async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((one) => crypto.subtle.digest("SHA-256", encoder.encode(one))));
  const left = new Uint8Array(x!);
  const right = new Uint8Array(y!);
  let differ = 0;
  for (let i = 0; i < left.length; i++) differ |= left[i]! ^ right[i]!;
  return differ === 0;
}

async function sign(secret: string, message: string): Promise<string> {
  const made = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", made, encoder.encode(message)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Whether a request from the sites repository is signed with the key. A note signs its own body; a request with
 * no body (reading a shoot's photos) signs its method and address instead, so one signature opens one address.
 * Answers with the refusal to send back, or nothing when the request is good.
 */
export async function signedBy(request: Request, slug: string, body: string): Promise<Response | null> {
  const secret = key();
  if (!secret) return text("Not found", 404);
  const at = Number(request.headers.get("x-studio-time"));
  if (!Number.isFinite(at) || Math.abs(Date.now() - at) > 5 * 60_000) return text("That note is too old.", 401);
  const signature = request.headers.get("x-studio-signature") ?? "";
  if (!(await same(signature, await sign(secret, `${at}.${slug}.${body}`)))) return text("Not allowed", 401);
  return null;
}

/** The job's word that it has begun, or that it stopped on a failed step. */
const Progress = z.object({
  state: z.enum(["started", "failed"]),
  stage: z.enum(["preview", "live"]),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  run: z.url().max(300).optional(),
});

/**
 * A deploy still counts as under way for this long without word from its job. The job itself stops at thirty
 * minutes, so a note that arrives any later than this cannot be about the same run.
 */
export const DEPLOY_WAIT = 35 * 60_000;

/** The row a note from the job belongs to: the deploy of that stage still under way, else a new one (a push). */
async function deployRow(siteId: string, stage: "preview" | "live") {
  const [open] = await db()
    .select()
    .from(siteDeploys)
    .where(
      and(
        eq(siteDeploys.siteId, siteId),
        eq(siteDeploys.stage, stage),
        inArray(siteDeploys.status, ["queued", "running"]),
        gt(siteDeploys.startedAt, Date.now() - DEPLOY_WAIT),
      ),
    )
    .orderBy(desc(siteDeploys.startedAt))
    .limit(1);
  if (open) return open;
  const [made] = await db().insert(siteDeploys).values({ siteId, stage, status: "running", by: "push" }).returning();
  return made!;
}

const pagePath = z.string().regex(PAGE_PATH);

const Deploy = z.object({
  stage: z.enum(["preview", "live"]),
  url: z.url().max(300),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  pages: z.number().int().min(0).max(5000),
  /** The lowest Lighthouse score of each kind across the site's pages. */
  scores: z.object({
    performance: z.number().min(0).max(100),
    accessibility: z.number().min(0).max(100),
    bestPractices: z.number().min(0).max(100),
    seo: z.number().min(0).max(100),
  }),
  run: z.url().max(300).optional(),
  /**
   * The page each of the site's lists lives at, from its plan: {} for a site with none. A note from before sites
   * sent this leaves what Studio has alone.
   */
  content: z
    .object({
      posts: pagePath.optional(),
      albums: pagePath.optional(),
      events: pagePath.optional(),
      sponsors: pagePath.optional(),
    })
    .optional(),
});

/**
 * A note from the repository's deploy job that a site is now served at an address. It is signed: the job sends
 * the time and a signature made from the key, the time and the exact body, so a copied note cannot be changed,
 * and one older than five minutes is refused.
 */
export async function siteDeployed(slug: string, request: Request): Promise<Response> {
  if (!key()) return text("Not found", 404);
  if (request.method !== "POST") return text("Use POST", 405);
  const body = await request.text();
  if (body.length > 20_000) return text("Too large", 413);
  const refused = await signedBy(request, slug, body);
  if (refused) return refused;

  let note: z.infer<typeof Deploy>;
  let progress: z.infer<typeof Progress> | undefined;
  try {
    const sent: unknown = JSON.parse(body);
    if (sent && typeof sent === "object" && "state" in sent) progress = Progress.parse(sent);
    note = progress ? (undefined as never) : Deploy.parse(sent);
  } catch {
    return text("That note is not in the expected form.", 400);
  }
  // A site's folder is named after its company, so the first deploy note for a company makes its site record.
  let [site] = await db().select().from(sites).where(eq(sites.slug, slug));
  if (!site) {
    const [company] = await db().select().from(companies).where(eq(companies.slug, slug));
    if (!company) return text(`Studio has no company called ${slug}.`, 404);
    [site] = await db().insert(sites).values({ name: company.name, companyId: company.id, slug }).returning();
    if (!site) return text("The site could not be recorded.", 500);
  }

  if (progress) {
    const row = await deployRow(site.id, progress.stage);
    await db()
      .update(siteDeploys)
      .set({
        status: progress.state === "started" ? "running" : "failed",
        commit: progress.commit,
        run: progress.run ?? row.run,
        ...(progress.state === "failed" ? { endedAt: Date.now() } : {}),
      })
      .where(eq(siteDeploys.id, row.id));
    if (progress.state === "failed") {
      await log(site.companyId, "site", `Deploy failed: ${site.name}`, progress.run ?? null, "Site builder");
      await tellJarvis({
        title: `Deploy failed: ${site.name}`,
        detail: `The ${progress.stage === "live" ? "deploy to their own domain" : "preview deploy"} did not finish. Site ${site.id}, deploy ${row.id}, in sites_deploy_log.`,
        // A preview that fails leaves the old preview up. Their own domain failing is what cannot wait.
        urgent: progress.stage === "live",
      });
    }
    return text("ok", 200);
  }

  const { content, ...shown } = note;
  const deploy: SiteDeploy = { ...shown, at: Date.now() };
  // The site's own plan is the truth about where its lists are, so each deploy writes them over what was typed.
  const lists = content && { content: Object.keys(content).length ? content : null };
  const row = await deployRow(site.id, note.stage);
  await db()
    .update(siteDeploys)
    .set({
      status: "passed",
      url: note.url,
      commit: note.commit,
      pages: note.pages,
      scores: note.scores,
      run: note.run ?? row.run,
      endedAt: Date.now(),
    })
    .where(eq(siteDeploys.id, row.id));
  await db()
    .update(sites)
    .set(
      note.stage === "preview"
        ? {
            previewDeploy: deploy,
            status: site.status === "planning" || site.status === "building" ? "review" : site.status,
            ...lists,
          }
        : // The domain is typed in Studio, never taken from a deploy: a late one must not put an old domain back.
          { liveDeploy: deploy, ...lists },
    )
    .where(eq(sites.id, site.id));
  // Every deploy is in the site's own history. The company's activity keeps the moments that matter to the
  // relationship: the first preview, and each time their own domain was published.
  if (note.stage === "live" || !site.previewDeploy)
    await log(
      site.companyId,
      "site",
      note.stage === "preview" ? `Preview is up: ${site.name}` : `Published to their domain: ${site.name}`,
      `${note.pages} pages at ${note.url}`,
      "Site builder",
    );
  return text("ok", 200);
}

const dotless = (name: string) => name.toLowerCase().replace(/\.$/, "");

/** One public DNS question, asked of Cloudflare's resolver so the answer is what the world sees, not a local copy. */
async function dns(name: string, type: "CNAME" | "A" | "NS"): Promise<string[]> {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(6000),
    });
    const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (body.Answer ?? []).filter((a) => a.type === { CNAME: 5, A: 1, NS: 2 }[type]).map((a) => dotless(a.data));
  } catch {
    return [];
  }
}

/** Where an address sends a visitor, without following it. Empty when it does not answer. */
async function answers(url: string): Promise<{ status: number; to: string }> {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    return { status: res.status, to: res.headers.get("location") ?? "" };
  } catch {
    return { status: 0, to: "" };
  }
}

/**
 * Whether a site's own domain is connected yet: the one record the client adds for `www`, the site answering
 * there, and the bare domain sending visitors on to `www`. It reads only public facts about the domain. The first
 * time everything is in place it marks the site live, so nobody has to remember to.
 */
export async function domainState(siteId: string) {
  const [site] = await db().select().from(sites).where(eq(sites.id, siteId));
  if (!site?.domain) throw new Problem("This site has no domain yet.");
  const www = `www.${site.domain}`;
  const [points, page, bare, plain, nameservers, addresses] = await Promise.all([
    dns(www, "CNAME"),
    answers(`https://${www}/`),
    answers(`https://${site.domain}/`),
    answers(`http://${site.domain}/`),
    dns(site.domain, "NS"),
    dns(www, "A"),
  ]);
  // Our side: the site must have been deployed for this very domain before any record of theirs can work.
  const ready = !!site.liveDeploy && new URL(site.liveDeploy.url).hostname === www;
  const forwards = [bare, plain].some(
    (a) => a.status >= 300 && a.status < 400 && dotless(a.to).startsWith(`https://${www}`),
  );
  const pointed = points.includes(SITES_TARGET);
  // Studio runs on the same Cloudflare zone that serves every client's www address, and a request from here to
  // that zone skips the site and reaches nothing. So when the page does not answer us, Cloudflare's own word
  // decides: the record is right, the address is active and its certificate is issued.
  // An answer only counts once the record points at us: before that it is their old website answering.
  let up = page.status === 200 && ready && pointed;
  let held: Awaited<ReturnType<typeof hostnameState>> | undefined;
  if (!up && ready && pointed) {
    try {
      held = await hostnameState(site.domain);
      up = held.registered && held.status === "active" && held.certificate === "active";
    } catch {
      // No token or no answer: leave it as not up, which is what the page itself told us.
    }
  }
  const live = up && forwards && site.status !== "live" && site.status !== "paused";
  if (live) {
    // Two checks can finish at once (yours and the client's page). Only the one that changes the record says so.
    const turned = await db()
      .update(sites)
      .set({ status: "live" })
      .where(and(eq(sites.id, siteId), ne(sites.status, "live")))
      .returning({ id: sites.id });
    if (turned.length) {
      await log(site.companyId, "site", `Site went live: ${site.name}`, `Answering at https://${www}/`, "Domain check");
      // The reminder to finish and launch is done once the site answers at their address.
      if (site.companyId) {
        const [owner] = await db()
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, site.companyId));
        if (owner) await settleTasks(site.companyId, `${owner.name} is paying.`);
      }
    }
  }

  // Only a site that is live can have a problem: before that, an unfinished connection is just unfinished.
  const hidden = points.length === 0 && addresses.length > 0;
  const found: SiteProblem | null =
    site.status !== "live" && !live
      ? null
      : nameservers.length === 0
        ? {
            cause: "domain",
            severity: "down",
            detail: `${site.domain} has no nameservers. The domain may have expired or been moved.`,
          }
        : hidden
          ? {
              cause: "proxy",
              severity: "down",
              detail: `www.${site.domain} has a proxy or forwarding option switched on over its record.`,
            }
          : !pointed
            ? {
                cause: "dns",
                severity: "down",
                detail: points.length
                  ? `The www record now points at ${points[0]} instead of ${SITES_TARGET}.`
                  : `The www record for ${site.domain} is gone.`,
              }
            : !up
              ? held?.registered && held.status === "active"
                ? {
                    cause: "certificate",
                    severity: "down",
                    detail:
                      `The certificate for ${www} is ${held.certificate.replaceAll("_", " ")}. ${held.problems[0] ?? ""}`.trim(),
                  }
                : {
                    cause: "hosting",
                    severity: "down",
                    detail: held
                      ? held.registered
                        ? `Cloudflare holds ${www} as ${held.status.replaceAll("_", " ")}. ${held.problems[0] ?? ""}`.trim()
                        : `${www} is no longer registered with Cloudflare. Deploy production again.`
                      : `${www} is not answering and Cloudflare could not be asked why.`,
                  }
              : !forwards
                ? {
                    cause: "forward",
                    severity: "issue",
                    detail: `${site.domain} without www no longer forwards to https://${www}. The site itself is up.`,
                  }
                : null;
  // Two looks at least a minute apart, so neither one slow answer nor two quick presses of "Check now" is an incident.
  const before = site.health?.misses ?? 0;
  const apart = !site.health?.at || Date.now() - site.health.at > 60_000;
  const misses = found ? (before === 0 ? 1 : before + (apart ? 1 : 0)) : 0;
  let problem = misses >= 2 ? found : null;
  const [open] = await db()
    .select()
    .from(siteIncidents)
    .where(and(eq(siteIncidents.siteId, siteId), isNull(siteIncidents.endedAt)))
    .orderBy(desc(siteIncidents.startedAt))
    .limit(1);
  if (problem && !open) {
    const cloud = await cloudflareStatus();
    // Our side looks wrong and Cloudflare itself reports trouble: that is the likelier cause.
    if (cloud.troubled && (problem.cause === "hosting" || problem.cause === "certificate"))
      problem = { ...problem, cause: "cloudflare", detail: `Cloudflare reports: ${cloud.summary}. ${problem.detail}` };
    await db()
      .insert(siteIncidents)
      .values({
        siteId,
        cause: problem.cause,
        severity: problem.severity,
        detail: problem.detail,
        cloudflare: cloud.troubled ? cloud.summary : null,
      });
    await log(
      site.companyId,
      "site",
      `${problem.severity === "down" ? "Site is down" : "Site has a problem"}: ${site.name}`,
      problem.detail,
      "Domain check",
    );
    await db()
      .insert(tasks)
      .values({
        companyId: site.companyId,
        title:
          `${site.name}: ${problem.severity === "down" ? "site is down" : "site has a problem"}. ${problem.detail}`.slice(
            0,
            300,
          ),
        dueAt: Date.now(),
      });
  } else if (problem && open) {
    // The same incident, seen again: keep what was first found unless it has got worse or changed its nature.
    if (open.cause !== problem.cause && open.cause !== "cloudflare")
      await db()
        .update(siteIncidents)
        .set({ cause: problem.cause, severity: problem.severity, detail: problem.detail })
        .where(eq(siteIncidents.id, open.id));
    else problem = { cause: open.cause, severity: open.severity, detail: open.detail };
  } else if (!found && open) {
    await db().update(siteIncidents).set({ endedAt: Date.now() }).where(eq(siteIncidents.id, open.id));
    await log(site.companyId, "site", `Problem over: ${site.name}`, `Was: ${open.detail}`, "Domain check");
  }
  const downSince = problem?.severity === "down" ? (site.downSince ?? Date.now()) : null;
  const health: SiteHealth = {
    record: pointed ? "right" : points.length ? "other" : "none",
    pointsAt: points[0] ?? null,
    up,
    forwards,
    ready,
    provider: guideFor(nameservers)?.id ?? null,
    hidden,
    at: Date.now(),
    misses,
    problem,
  };
  await db()
    .update(sites)
    .set({ health, downSince, ...(live ? { status: "live" } : {}) })
    .where(eq(sites.id, siteId));
  return health;
}

/** The schedule's turn: look again at the few domains looked at longest ago. Every domain comes round in minutes. */
export async function watchDomains(): Promise<void> {
  // A paused site is not watched, so whatever was wrong when it was paused is closed instead of staying open for good.
  const paused = await db()
    .select({ id: sites.id })
    .from(sites)
    .innerJoin(siteIncidents, and(eq(siteIncidents.siteId, sites.id), isNull(siteIncidents.endedAt)))
    .where(eq(sites.status, "paused"));
  for (const { id } of paused) {
    await db()
      .update(siteIncidents)
      .set({ endedAt: Date.now() })
      .where(and(eq(siteIncidents.siteId, id), isNull(siteIncidents.endedAt)));
    await db().update(sites).set({ downSince: null }).where(eq(sites.id, id));
  }
  const due = await db()
    .select({ id: sites.id })
    .from(sites)
    .where(
      and(
        isNotNull(sites.domain),
        ne(sites.status, "paused"),
        sql`coalesce(json_extract(${sites.health}, '$.at'), 0) < ${Date.now() - 5 * 60_000}`,
      ),
    )
    .orderBy(sql`coalesce(json_extract(${sites.health}, '$.at'), 0)`)
    .limit(4);
  await Promise.all(
    due.map((site) => domainState(site.id).catch((error: unknown) => console.error("domain watch", error))),
  );
}

const DOMAIN = /^(?!www\.)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/** A domain as someone might paste it, reduced to the bare name: no scheme, no www, no path. */
export function bareDomain(typed: string): string {
  const name = typed
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");
  if (!DOMAIN.test(name)) throw new Problem("That is not a domain. It should look like example.com.");
  return name;
}

/**
 * Takes a site off its own domain: the live site and its www address come down at Cloudflare, and the record goes
 * back to a preview. What the site was on that domain (its deploys there, its checks, its problems) goes with it,
 * since none of it says anything about the site now.
 */
export async function removeDomain(siteId: string): Promise<{ domain: string }> {
  const [site] = await db().select().from(sites).where(eq(sites.id, siteId));
  if (!site?.domain) throw new Problem("This site has no domain to remove.");
  const domain = site.domain;
  // Nothing was ever put up for a domain that was only typed, so there is nothing to take down.
  if (site.liveDeploy || (await hostnameState(domain).catch(() => null))?.registered)
    await startDeploy(siteId, "live", "remove");
  await db()
    .delete(siteDeploys)
    .where(and(eq(siteDeploys.siteId, siteId), eq(siteDeploys.stage, "live")));
  await db().delete(siteIncidents).where(eq(siteIncidents.siteId, siteId));
  await db()
    .update(sites)
    .set({
      domain: null,
      liveDeploy: null,
      health: null,
      downSince: null,
      status: site.status === "live" ? "review" : site.status,
      updatedAt: Date.now(),
    })
    .where(eq(sites.id, siteId));
  await log(site.companyId, "site", `Domain removed: ${site.name}`, `Was www.${domain}`, "Studio");
  return { domain };
}

/** Whether Studio holds what it needs to start a deploy. */
export const canDeploy = () => !!(env as { SITES_GITHUB_TOKEN?: string }).SITES_GITHUB_TOKEN;

/**
 * Starts the sites repository's deploy job for one site. A live deploy is built for the domain on the site's
 * record, which is the only place a client's domain is kept. The job tells Studio when it is done (siteDeployed).
 */
export async function startDeploy(
  siteId: string,
  stage: "preview" | "live",
  action: "deploy" | "remove" = "deploy",
): Promise<{ runs: string; id?: string }> {
  const { SITES_GITHUB_TOKEN: token, SITES_REPO: repo } = env as { SITES_GITHUB_TOKEN?: string; SITES_REPO?: string };
  if (!token || !repo)
    throw new Problem("Studio has no GitHub token here. It is captured when Studio is deployed to production.");
  const [site] = await db().select().from(sites).where(eq(sites.id, siteId));
  if (!site?.slug) throw new Problem("This site has no preview name, so there is no folder to deploy.");
  if (site.byHand) throw new Problem("This site is being worked on by hand. Turn that off before deploying it.");
  if (stage === "live" && !site.domain) throw new Problem("Add the domain first.");
  const [busy] = await db()
    .select({ id: siteDeploys.id })
    .from(siteDeploys)
    .where(
      and(
        eq(siteDeploys.siteId, site.id),
        eq(siteDeploys.stage, stage),
        inArray(siteDeploys.status, ["queued", "running"]),
        gt(siteDeploys.startedAt, Date.now() - DEPLOY_WAIT),
      ),
    );
  if (busy) throw new Problem("A deploy of this site is already under way. It takes about two minutes.");
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/deploy.yml/dispatches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "studio",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      ref: "main",
      inputs: { site: site.slug, stage, action, ...(stage === "live" ? { domain: site.domain } : {}) },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const said = (await res.text()).slice(0, 300);
    console.error("deploy start", res.status, said);
    throw new Problem(
      res.status === 401 || res.status === 403
        ? "GitHub refused Studio's token. Deploy Studio again to capture a fresh one."
        : res.status === 404
          ? `GitHub has no deploy job at ${repo}, or the token cannot see it.`
          : res.status === 422
            ? "GitHub did not accept the deploy. The sites repository may not have this version of the job yet."
            : `GitHub answered ${res.status}. Try again in a minute.`,
    );
  }
  const runs = `https://github.com/${repo}/actions/workflows/deploy.yml`;
  if (action !== "deploy") return { runs };
  const [made] = await db()
    .insert(siteDeploys)
    .values({ siteId: site.id, stage, status: "queued", by: "studio" })
    .returning({ id: siteDeploys.id });
  return { runs, id: made?.id };
}

const github = async (path: string, accept = "application/vnd.github+json") => {
  const { SITES_GITHUB_TOKEN: token, SITES_REPO: repo } = env as { SITES_GITHUB_TOKEN?: string; SITES_REPO?: string };
  if (!token || !repo) throw new Problem("Studio has no GitHub token here.");
  return fetch(`https://api.github.com/repos/${repo}${path}`, {
    headers: { authorization: `Bearer ${token}`, accept, "x-github-api-version": "2022-11-28", "user-agent": "studio" },
    signal: AbortSignal.timeout(15_000),
  });
};

/** The colour codes a terminal understands and a page does not. */
const COLOUR = new RegExp(`${String.fromCodePoint(27)}\\[[0-9;]*m`, "g");

/** The steps of one deploy's job and the end of its log, read from GitHub when someone opens it. */
export async function deployLog(deployId: string) {
  const [row] = await db()
    .select({ run: siteDeploys.run, slug: sites.slug })
    .from(siteDeploys)
    .innerJoin(sites, eq(siteDeploys.siteId, sites.id))
    .where(eq(siteDeploys.id, deployId));
  const runId = /\/actions\/runs\/(\d+)/.exec(row?.run ?? "")?.[1];
  if (!row || !runId) throw new Problem("The job has not reported in yet, so there is no log to read.");
  const listed = await github(`/actions/runs/${runId}/jobs?per_page=50`);
  if (!listed.ok) throw new Problem(`GitHub answered ${listed.status} for that job.`);
  const { jobs } = (await listed.json()) as {
    jobs: {
      id: number;
      name: string;
      html_url: string;
      steps?: { name: string; conclusion: string | null; number: number }[];
    }[];
  };
  const job = jobs.find((one) => one.name === row.slug);
  if (!job) throw new Problem("That run has no job for this site.");
  const logs = await github(`/actions/jobs/${job.id}/logs`);
  // Each line starts with a timestamp, and the job's own lines carry colour codes. Neither helps a reader.
  const lines = logs.ok
    ? (await logs.text())
        .split("\n")
        .map((line) => line.replace(/^\S+Z /, "").replaceAll(COLOUR, ""))
        .filter((line) => !/^##\[(group|endgroup)\]/.test(line))
    : [];
  return {
    url: job.html_url,
    steps: (job.steps ?? [])
      .filter((step) => !/^(Set up job|Complete job|Post |Run )/.test(step.name) && step.conclusion !== "skipped")
      .map((step) => ({ name: step.name, result: step.conclusion })),
    tail: lines.slice(-160).join("\n").slice(-16_000),
  };
}

// ── Cloudflare, read only ─────────────────────────────────────────────────────────────────────────

const HOST_ZONE = "morgannstovold.com";
const cloudflare = async (path: string, init?: RequestInit) => {
  const { CF_READ_TOKEN: token } = env as { CF_READ_TOKEN?: string };
  if (!token) throw new Problem("Studio has no Cloudflare token here. It is made when Studio is deployed.");
  return fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
};
let zoneId: string | undefined;

/** What Cloudflare says about a client's www address: whether it is registered, verified, and has its certificate. */
export async function hostnameState(domain: string) {
  if (!zoneId) {
    const zones = (await (await cloudflare(`/zones?name=${HOST_ZONE}`)).json()) as { result?: { id: string }[] };
    zoneId = zones.result?.[0]?.id;
    if (!zoneId) throw new Problem("Cloudflare did not show Studio the zone. Its token may lack Zone Read.");
  }
  const res = await cloudflare(`/zones/${zoneId}/custom_hostnames?hostname=www.${domain}`);
  const body = (await res.json()) as {
    success?: boolean;
    errors?: { message: string }[];
    result?: {
      status: string;
      ssl?: { status: string; validation_errors?: { message: string }[] };
      verification_errors?: string[];
    }[];
  };
  if (!res.ok || !body.success) throw new Problem(`Cloudflare said: ${body.errors?.[0]?.message ?? res.status}`);
  const one = body.result?.[0];
  return one
    ? {
        registered: true as const,
        status: one.status,
        certificate: one.ssl?.status ?? "none",
        problems: [...(one.verification_errors ?? []), ...(one.ssl?.validation_errors ?? []).map((e) => e.message)],
      }
    : { registered: false as const };
}

/** Page views and visits for one address over the last days, from Cloudflare Web Analytics. People only, no bots. */
export async function visitors(host: string, days: number) {
  const { CF_ACCOUNT_ID: account } = env as { CF_ACCOUNT_ID?: string };
  if (!account) throw new Problem("Studio does not know its Cloudflare account here.");
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  const filter = `{AND: [{datetime_geq: "${from.toISOString()}", datetime_leq: "${to.toISOString()}"}, {requestHost: ${JSON.stringify(host)}}, {bot: 0}]}`;
  const group = (name: string, dimension: string, order: string, limit: number) =>
    `${name}: rumPageloadEventsAdaptiveGroups(limit: ${limit}, filter: ${filter}, orderBy: [${order}]) { count sum { visits } dimensions { key: ${dimension} } }`;
  const query = `{ viewer { accounts(filter: {accountTag: ${JSON.stringify(account)}}) {
    ${group("byDay", "date", "date_ASC", 100)}
    ${group("byPage", "requestPath", "count_DESC", 12)}
    ${group("byReferer", "refererHost", "count_DESC", 8)}
  } } }`;
  const res = await cloudflare("/graphql", { method: "POST", body: JSON.stringify({ query }) });
  type Row = { count: number; sum: { visits: number }; dimensions: { key: string } };
  const body = (await res.json()) as {
    errors?: { message: string }[] | null;
    data?: { viewer: { accounts: { byDay: Row[]; byPage: Row[]; byReferer: Row[] }[] } } | null;
  };
  const got = body.data?.viewer.accounts[0];
  if (!res.ok || body.errors?.length || !got)
    throw new Problem(`Cloudflare's analytics said: ${body.errors?.[0]?.message ?? `status ${res.status}`}`);
  const rows = (list: Row[]) =>
    list.map((row) => ({ key: row.dimensions.key, views: row.count, visits: row.sum.visits }));
  return { host, days, byDay: rows(got.byDay), byPage: rows(got.byPage), byReferer: rows(got.byReferer) };
}

let cloudSeen: { at: number; troubled: boolean; summary: string } | undefined;

/** What Cloudflare's public status page says right now. Asked at most once every few minutes. */
export async function cloudflareStatus(): Promise<{ troubled: boolean; summary: string }> {
  if (cloudSeen && cloudSeen.at > Date.now() - 5 * 60_000) return cloudSeen;
  try {
    const res = await fetch("https://www.cloudflarestatus.com/api/v2/summary.json", {
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.json()) as {
      status?: { indicator?: string; description?: string };
      incidents?: { name: string; status: string }[];
    };
    const live = (body.incidents ?? []).filter((one) => one.status !== "resolved" && one.status !== "postmortem");
    // Cloudflare lists something minor on most days, for one city or one product. Only a major or critical
    // state is treated as a likely cause of a site being down; the rest is shown and blamed for nothing.
    const troubled = body.status?.indicator === "major" || body.status?.indicator === "critical";
    cloudSeen = {
      at: Date.now(),
      troubled,
      summary:
        live.length && body.status?.indicator !== "none"
          ? `${body.status?.description ?? "Some problems"} (${live.length} open ${live.length === 1 ? "notice" : "notices"})`
          : (body.status?.description ?? "No problems reported"),
    };
  } catch {
    cloudSeen = { at: Date.now(), troubled: false, summary: "Cloudflare's status page could not be read" };
  }
  return cloudSeen;
}

/** Every site's incidents over the last days, newest first, with what Cloudflare says now. */
export async function incidentHistory(siteIds?: string[], days = 30) {
  const rows = await db()
    .select({ incident: siteIncidents, name: sites.name })
    .from(siteIncidents)
    .innerJoin(sites, eq(siteIncidents.siteId, sites.id))
    .where(
      and(
        gt(siteIncidents.startedAt, Date.now() - days * 86_400_000),
        siteIds ? inArray(siteIncidents.siteId, siteIds.length ? siteIds : [""]) : undefined,
      ),
    )
    .orderBy(desc(siteIncidents.startedAt))
    .limit(50);
  return rows.map(({ incident, name }) => ({ ...incident, name }));
}
