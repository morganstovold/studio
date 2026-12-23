/**
 * What the site builder's repository may tell Studio: that a site was deployed.
 *
 * The address is open to the internet, because GitHub's machines cannot sign in. So it is locked with SITES_KEY, a
 * long secret held here and in the repository's secrets and nowhere else. With no key set it answers "not found".
 * A deploy note can only change the few fields that describe a deploy.
 */
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { companies, type SiteDeploy, sites } from "../db/schema.ts";
import { SITES_TARGET } from "../lib/portal.ts";
import { db, log, Problem } from "./core.server.ts";

const text = (body: string, status: number) => new Response(body, { status });
const key = () => (env as { SITES_KEY?: string }).SITES_KEY ?? "";
const encoder = new TextEncoder();

/** Compares two strings in the same time whatever they hold, so the answer leaks nothing about the secret. */
async function same(a: string, b: string): Promise<boolean> {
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
});

/**
 * A note from the repository's deploy job that a site is now served at an address. It is signed: the job sends
 * the time and a signature made from the key, the time and the exact body, so a copied note cannot be changed,
 * and one older than five minutes is refused.
 */
export async function siteDeployed(slug: string, request: Request): Promise<Response> {
  const secret = key();
  if (!secret) return text("Not found", 404);
  if (request.method !== "POST") return text("Use POST", 405);
  const body = await request.text();
  if (body.length > 20_000) return text("Too large", 413);
  const at = Number(request.headers.get("x-studio-time"));
  if (!Number.isFinite(at) || Math.abs(Date.now() - at) > 5 * 60_000) return text("That note is too old.", 401);
  const signature = request.headers.get("x-studio-signature") ?? "";
  if (!(await same(signature, await sign(secret, `${at}.${slug}.${body}`)))) return text("Not allowed", 401);

  let note: z.infer<typeof Deploy>;
  try {
    note = Deploy.parse(JSON.parse(body));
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

  const deploy: SiteDeploy = { ...note, at: Date.now() };
  await db()
    .update(sites)
    .set(
      note.stage === "preview"
        ? {
            previewDeploy: deploy,
            status: site.status === "planning" || site.status === "building" ? "review" : site.status,
          }
        : // The site's own files name its domain, so Studio's record follows them: one place to set it. The site is
          // not called live yet. The client page's domain check does that, once their address really answers.
          { liveDeploy: deploy, domain: new URL(note.url).hostname.replace(/^www\./, "") },
    )
    .where(eq(sites.id, site.id));
  await log(
    site.companyId,
    "site",
    note.stage === "preview" ? `Preview updated: ${site.name}` : `Deployed for its own domain: ${site.name}`,
    `${note.pages} pages at ${note.url}`,
    "Site builder",
  );
  return text("ok", 200);
}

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
 * Whether a site's own domain is connected yet: the one record the client adds for `www`, the site answering
 * there, and the bare domain sending visitors on to `www`. It reads only public facts about the domain. The first
 * time everything is in place it marks the site live, so nobody has to remember to.
 */
export async function domainState(siteId: string) {
  const [site] = await db().select().from(sites).where(eq(sites.id, siteId));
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
  if (up && forwards && site.status !== "live" && site.status !== "paused") {
    await db().update(sites).set({ status: "live" }).where(eq(sites.id, siteId));
    await log(site.companyId, "site", `Site went live: ${site.name}`, `Answering at https://${www}/`, "Domain check");
  }
  return {
    /** The `www` record: right, pointing somewhere else, or not there. */
    record: points.includes(SITES_TARGET) ? ("right" as const) : points.length ? ("other" as const) : ("none" as const),
    pointsAt: points[0] ?? null,
    /** The site answers at www with a certificate. This follows the record by a few minutes. */
    up,
    /** The address without www sends visitors to www. */
    forwards,
  };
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

/** Whether Studio holds what it needs to start a deploy. */
export const canDeploy = () => !!(env as { SITES_GITHUB_TOKEN?: string }).SITES_GITHUB_TOKEN;

/**
 * Starts the sites repository's deploy job for one site. A live deploy is built for the domain on the site's
 * record, which is the only place a client's domain is kept. The job tells Studio when it is done (siteDeployed).
 */
export async function startDeploy(siteId: string, stage: "preview" | "live"): Promise<{ runs: string }> {
  const { SITES_GITHUB_TOKEN: token, SITES_REPO: repo } = env as { SITES_GITHUB_TOKEN?: string; SITES_REPO?: string };
  if (!token || !repo)
    throw new Problem("Studio has no GitHub token here. It is captured when Studio is deployed to production.");
  const [site] = await db().select().from(sites).where(eq(sites.id, siteId));
  if (!site?.slug) throw new Problem("This site has no preview name, so there is no folder to deploy.");
  if (site.byHand) throw new Problem("This site is being worked on by hand. Turn that off before deploying it.");
  if (stage === "live" && !site.domain) throw new Problem("Add the domain first.");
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
      inputs: { site: site.slug, stage, ...(stage === "live" ? { domain: site.domain } : {}) },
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
  await log(
    site.companyId,
    "site",
    stage === "preview" ? `Preview deploy started: ${site.name}` : `Deploy started for ${site.domain}: ${site.name}`,
    null,
    "Studio",
  );
  return { runs: `https://github.com/${repo}/actions/workflows/deploy.yml` };
}
