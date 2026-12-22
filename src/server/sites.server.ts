/**
 * What the site builder's repository may ask of Studio: a site's photos, and a note that a site was deployed.
 *
 * These addresses are open to the internet, because GitHub's machines cannot sign in. So each one is locked with
 * SITES_KEY, a long secret held here and in the repository's secrets and nowhere else. With no key set, every one
 * of them answers "not found". Nothing here can delete anything, and a deploy note can only change the few fields
 * that describe a deploy.
 */
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { type SiteDeploy, sites } from "../db/schema.ts";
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

const PHOTO = /^[a-z0-9][a-z0-9._-]{0,120}\.(jpe?g|png|webp|avif)$/;
const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};
const LARGEST = 25 * 1024 * 1024;
export const sitePhotoKey = (slug: string, file: string) => `sites/${slug}/photos/${file}`;

/** One photo of one site, read or stored by its file name. Reading and storing both need the key. */
export async function sitePhoto(slug: string, file: string, request: Request, files: R2Bucket): Promise<Response> {
  const secret = key();
  if (!secret) return text("Not found", 404);
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!(await same(given, secret))) return text("Not allowed", 401);
  if (!PHOTO.test(file)) return text("That is not a photo's file name.", 400);
  if (request.method === "GET") {
    const stored = await files.get(sitePhotoKey(slug, file));
    if (!stored) return text("Not found", 404);
    return new Response(stored.body, { headers: { "content-type": TYPES[file.split(".").pop()!]! } });
  }
  if (request.method === "PUT") {
    const body = await request.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > LARGEST) return text("A photo is between 1 byte and 25 MB.", 413);
    // The first bytes say what a file really is, whatever its name claims.
    const head = new Uint8Array(body.slice(0, 12));
    const is = (...bytes: number[]) => bytes.every((byte, at) => head[at] === byte);
    const riff = is(0x52, 0x49, 0x46, 0x46);
    const box = head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70;
    if (!(is(0xff, 0xd8, 0xff) || is(0x89, 0x50, 0x4e, 0x47) || riff || box))
      return text("That is not a picture.", 415);
    await files.put(sitePhotoKey(slug, file), body);
    return text("stored", 200);
  }
  return text("Use GET or PUT", 405);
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
  const [site] = await db().select().from(sites).where(eq(sites.slug, slug));
  if (!site) return text(`Studio has no site with the preview name ${slug}. Add it on the company's page first.`, 404);

  const deploy: SiteDeploy = { ...note, at: Date.now() };
  await db()
    .update(sites)
    .set(
      note.stage === "preview"
        ? {
            previewDeploy: deploy,
            status: site.status === "planning" || site.status === "building" ? "review" : site.status,
          }
        : { liveDeploy: deploy, status: "live" },
    )
    .where(eq(sites.id, site.id));
  await log(
    site.companyId,
    "site",
    note.stage === "preview" ? `Preview updated: ${site.name}` : `Site went live: ${site.name}`,
    `${note.pages} pages at ${note.url}`,
    "Site builder",
  );
  return text("ok", 200);
}
