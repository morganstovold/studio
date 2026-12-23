/**
 * What the site builder's repository may tell Studio: that a site was deployed.
 *
 * The address is open to the internet, because GitHub's machines cannot sign in. So it is locked with SITES_KEY, a
 * long secret held here and in the repository's secrets and nowhere else. With no key set it answers "not found".
 * A deploy note can only change the few fields that describe a deploy.
 */
import { env } from "cloudflare:workers";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";

import { companies, type SiteDeploy, siteDeploys, sites } from "../db/schema.ts";
import { guideFor, SITES_TARGET } from "../lib/portal.ts";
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

/** The job's word that it has begun, or that it stopped on a failed step. */
const Progress = z.object({
  state: z.enum(["started", "failed"]),
  stage: z.enum(["preview", "live"]),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  run: z.url().max(300).optional(),
});

/** A deploy still counts as under way for this long without word from its job. The job itself stops at ten minutes. */
export const DEPLOY_WAIT = 15 * 60_000;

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
    if (progress.state === "failed")
      await log(site.companyId, "site", `Deploy failed: ${site.name}`, progress.run ?? null, "Site builder");
    return text("ok", 200);
  }

  const deploy: SiteDeploy = { ...note, at: Date.now() };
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
  let up = page.status === 200;
  if (!up && ready && pointed) {
    try {
      const held = await hostnameState(site.domain);
      up = held.registered && held.status === "active" && held.certificate === "active";
    } catch {
      // No token or no answer: leave it as not up, which is what the page itself told us.
    }
  }
  if (up && forwards && site.status !== "live" && site.status !== "paused") {
    await db().update(sites).set({ status: "live" }).where(eq(sites.id, siteId));
    await log(site.companyId, "site", `Site went live: ${site.name}`, `Answering at https://${www}/`, "Domain check");
  }
  return {
    /** The `www` record: right, pointing somewhere else, or not there. */
    record: pointed ? ("right" as const) : points.length ? ("other" as const) : ("none" as const),
    pointsAt: points[0] ?? null,
    /** The site answers at www with a certificate. This follows the record by a few minutes. */
    up,
    /** The address without www sends visitors to www. */
    forwards,
    /** The site has been deployed for this domain. Until then their records lead nowhere, and that is on us. */
    ready,
    /** Who runs the domain's DNS, by its nameservers: picks the instructions shown. */
    provider: guideFor(nameservers)?.id ?? null,
    /** www has addresses but no visible CNAME: a proxy or forwarding option is switched on over the record. */
    hidden: points.length === 0 && addresses.length > 0,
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
  await db().insert(siteDeploys).values({ siteId: site.id, stage, status: "queued", by: "studio" });
  await log(
    site.companyId,
    "site",
    stage === "preview" ? `Preview deploy started: ${site.name}` : `Deploy started for ${site.domain}: ${site.name}`,
    null,
    "Studio",
  );
  return { runs: `https://github.com/${repo}/actions/workflows/deploy.yml` };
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
      .filter((step) => !/^(Set up job|Complete job|Post )/.test(step.name))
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
