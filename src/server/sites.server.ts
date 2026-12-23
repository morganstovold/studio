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
import { db, log } from "./core.server.ts";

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
