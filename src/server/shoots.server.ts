/**
 * Photo shoots: the photos a contracted photographer delivers for a client, kept whole.
 *
 * Every delivered file is stored untouched in the private bucket, with two smaller copies for screens. Three kinds
 * of reader reach them, each through its own address and its own check:
 *   you            from Studio, signed in
 *   the client     from their private page, once you have shared the album with them
 *   a site build   from the sites repository, signed with SITES_KEY, which takes the photos a site will use
 *
 * Nothing here is public. A photo reaches the open web only when a build puts a copy of it on the client's site.
 */
import { env } from "cloudflare:workers";
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { money } from "../lib/format.ts";
import { photographerAgreement, photoRelease } from "../lib/papers.ts";
import {
  crc32,
  DIRECT_BYTES,
  MAX_PHOTO_BYTES,
  MOST_PHOTOS,
  type PhotoSize,
  photoName,
  photoType,
  PREVIEWS,
  SHOOT_KINDS,
  shootKind,
  zipLength,
  zipStream,
} from "../lib/shoots.ts";
import { APP_URL, db, found, log, Problem, profile, secretToken } from "./core.server.ts";
import { type Actor, reader, record } from "./members.server.ts";
import { signedBy } from "./sites.server.ts";

interface Bindings {
  FILES: R2Bucket;
  PHOTOS: ImagesBinding;
  SECRET_KEY: string;
}
const bindings = () => env as unknown as Bindings;
const text = (body: string, status: number) => new Response(body, { status });
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "no-store" } });

const keyOf = (shootId: string, photoId: string, size: PhotoSize) =>
  `shoots/${shootId}/${photoId}/${size === "original" ? "original" : `${size}.webp`}`;

type Photo = typeof t.shootPhotos.$inferSelect;

// ── Making the smaller copies ────────────────────────────────────────────────────────────────────────────────────

interface Size {
  width: number;
  height: number;
}
/** Reads a stored original's size and makes smaller WebP copies of it. */
interface Resizer {
  size(): Promise<Size>;
  copy(width: number): Promise<ArrayBuffer>;
}

/** Thrown when Cloudflare hands a large photo back untouched, which is what it does while resizing is off. */
class ResizingOff extends Error {}

const SOURCE_FOR = 10 * 60_000;
const encoder = new TextEncoder();
async function sourceMark(key: string, until: number): Promise<string> {
  const secret = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(bindings().SECRET_KEY)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign("HMAC", secret, encoder.encode(`photo source ${key} ${until}`)),
  );
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The resizer for one stored original.
 *
 * Up to 20 MB the file is handed to the resizer directly. Past that the resizer refuses a file handed to it, but
 * still takes one it fetches itself from an address, up to 100 MB. So a large original gets an address that works
 * for ten minutes and is signed with this app's own key, and Cloudflare reads the file from there. The address is
 * answered by `photoSource` below and is the only way an original leaves the bucket without a sign-in.
 */
function resizer(key: string, bytes: number): Resizer {
  const { FILES: files, PHOTOS: photos } = bindings();
  const open = async () => (await files.get(key))!.body;
  if (bytes <= DIRECT_BYTES)
    return {
      async size() {
        const info = await photos.info(await open());
        if (!("width" in info)) throw new Error("no size");
        return info;
      },
      async copy(width) {
        const made = await photos
          .input(await open())
          .transform({ width, fit: "scale-down" })
          .output({ format: "image/webp", quality: 80 });
        return made.response().arrayBuffer();
      },
    };

  const ask = async (image: RequestInitCfPropertiesImage): Promise<Response> => {
    const until = Date.now() + SOURCE_FOR;
    const address = `${APP_URL()}/api/media/source/${key.split("/").slice(1, 3).join("/")}?until=${until}&mark=${await sourceMark(key, until)}`;
    const response = await fetch(address, { cf: { image } });
    if (!response.ok) throw new Error(`resizing ${key}: ${response.status} ${(await response.text()).slice(0, 300)}`);
    return response;
  };
  return {
    async size() {
      const response = await ask({ format: "json" });
      if (!response.headers.get("content-type")?.includes("json")) throw new ResizingOff();
      const info = (await response.json()) as { original?: Partial<Size> } & Partial<Size>;
      const width = info.original?.width ?? info.width;
      const height = info.original?.height ?? info.height;
      if (!width || !height) throw new Error("no size");
      return { width, height };
    },
    async copy(width) {
      const response = await ask({ width, fit: "scale-down", format: "webp", quality: 80 });
      if (!response.headers.get("content-type")?.includes("webp")) throw new ResizingOff();
      return response.arrayBuffer();
    },
  };
}

const RESIZING_OFF =
  "is larger than 20 MB, and photos that large need image transformations switched on for this address in Cloudflare (Images, then Transformations). Switch it on and send the photo again.";

/**
 * A large original, for Cloudflare's resizer and nothing else: the address is signed, names one file and stops
 * working after ten minutes.
 */
export async function photoSource(shootId: string, photoId: string, url: URL): Promise<Response> {
  const key = keyOf(shootId, photoId, "original");
  const until = Number(url.searchParams.get("until"));
  const mark = url.searchParams.get("mark") ?? "";
  if (!Number.isInteger(until) || until < Date.now() || until > Date.now() + SOURCE_FOR) return text("Not found", 404);
  const right = await sourceMark(key, until);
  let differ = mark.length ^ right.length;
  for (let i = 0; i < right.length; i++) differ |= right.charCodeAt(i) ^ (mark.charCodeAt(i) || 0);
  if (differ) return text("Not found", 404);
  const object = await bindings().FILES.get(key);
  if (!object) return text("Not found", 404);
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "content-length": String(object.size),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

// ── Taking a delivery ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One delivered photo, sent as the body of a request with its name in the address. The file goes straight through
 * to the bucket without being held in memory, and its CRC is taken as it passes. A file already in this shoot is
 * recognised and not kept twice, so a delivery that stopped halfway can simply be sent again.
 */
export async function takePhoto(shootId: string, request: Request, url: URL): Promise<Response> {
  if (request.method !== "POST") return text("Use POST", 405);
  const name = photoName(url.searchParams.get("name") ?? "");
  if (!name) throw new Problem("That file is not a finished photo. Send JPEG, PNG, HEIC, WebP or AVIF files.");
  const length = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isInteger(length) || length <= 0) throw new Problem("No photo was sent.");
  if (length > MAX_PHOTO_BYTES)
    throw new Problem(`${name} is larger than 90 MB. Ask for a full-size JPEG instead of a raw or layered file.`);
  const [shoot] = await db().select().from(t.shoots).where(eq(t.shoots.id, shootId));
  if (!shoot) throw new Problem("That shoot no longer exists.");
  const [count] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(t.shootPhotos)
    .where(eq(t.shootPhotos.shootId, shootId));
  if ((count?.n ?? 0) >= MOST_PHOTOS)
    throw new Problem(
      `A shoot holds ${MOST_PHOTOS.toLocaleString()} photos at most. Start a second shoot for the rest.`,
    );

  const { FILES: files, PHOTOS: photos } = bindings();
  const id = crypto.randomUUID();
  const original = keyOf(shootId, id, "original");
  let crc = 0;
  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      crc = crc32(chunk, crc);
      controller.enqueue(chunk);
    },
  });
  await files.put(original, request.body.pipeThrough(counted).pipeThrough(new FixedLengthStream(length)), {
    httpMetadata: { contentType: photoType(name)! },
  });
  const dropped = async (why: Problem) => {
    await files.delete([original, ...PREVIEWS.map((width) => keyOf(shootId, id, width))]);
    return why;
  };

  const [same] = await db()
    .select({ id: t.shootPhotos.id })
    .from(t.shootPhotos)
    .where(
      and(
        eq(t.shootPhotos.shootId, shootId),
        eq(t.shootPhotos.name, name),
        eq(t.shootPhotos.bytes, length),
        eq(t.shootPhotos.crc, crc),
      ),
    );
  if (same) {
    await files.delete(original);
    return json({ id: same.id, again: true });
  }

  const resize = resizer(original, length);
  let stored: Size;
  try {
    stored = await resize.size();
  } catch (error) {
    if (error instanceof ResizingOff) throw await dropped(new Problem(`${name} ${RESIZING_OFF}`));
    console.error("shoot photo size", error);
    throw await dropped(new Problem(`${name} could not be read as a photo. It may be damaged.`));
  }
  const widest = Math.max(stored.width, stored.height);
  const sizes: number[] = PREVIEWS.filter((width) => width <= widest);
  if (!sizes.length) sizes.push(Math.max(stored.width, 1));
  // A camera stores some photos sideways with a note to turn them. The smaller copies come out turned, so the
  // first one says which way up a person sees it.
  let seen = stored;
  try {
    for (const width of sizes) {
      const out = await resize.copy(width);
      await files.put(keyOf(shootId, id, width as PhotoSize), out, { httpMetadata: { contentType: "image/webp" } });
      if (width === sizes[0]) {
        const info = await photos.info(new Blob([out]).stream());
        if ("width" in info && info.width > info.height !== stored.width > stored.height)
          seen = { width: stored.height, height: stored.width };
      }
    }
  } catch (error) {
    if (error instanceof ResizingOff) throw await dropped(new Problem(`${name} ${RESIZING_OFF}`));
    console.error("shoot preview", error);
    throw await dropped(new Problem(`${name} could not be made into a preview. Try sending it again.`));
  }

  await db()
    .insert(t.shootPhotos)
    .values({
      id,
      shootId,
      name,
      type: photoType(name)!,
      bytes: length,
      crc,
      ...seen,
      sizes,
      position: Date.now(),
    });
  if (!shoot.deliveredAt) {
    await db()
      .update(t.shoots)
      .set({
        deliveredAt: Date.now(),
        coverId: shoot.coverId ?? id,
        status: ["planned", "booked", "shot"].includes(shoot.status) ? "delivered" : shoot.status,
        updatedAt: Date.now(),
      })
      .where(eq(t.shoots.id, shootId));
    await log(shoot.companyId, "shoot", `Photos arrived: ${shoot.title}`);
  }
  return json({ id, again: false });
}

// ── Sending a photo ──────────────────────────────────────────────────────────────────────────────────────────────

const quoted = (name: string) => name.replaceAll(/[^\w. ()-]/g, "_");

async function send(photo: Photo, size: PhotoSize, download: boolean): Promise<Response> {
  // A small photo has no larger copy: the nearest one that exists is sent.
  const width = size === "original" ? size : (photo.sizes.findLast((one) => one <= size) ?? photo.sizes[0]);
  const object = width && (await bindings().FILES.get(keyOf(photo.shootId, photo.id, width as PhotoSize)));
  if (!object) return text("Not found", 404);
  return new Response(object.body, {
    headers: {
      "content-type": width === "original" ? photo.type : "image/webp",
      "content-length": String(object.size),
      // Private: these are a client's unpublished photos. A browser may keep its own copy; nothing in between may.
      // A photo's files never change once stored, so that copy is good for a year.
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      ...(download ? { "content-disposition": `attachment; filename="${quoted(photo.name)}"` } : {}),
    },
  });
}

export const sizeOf = (word: string): PhotoSize => (word === "original" ? word : (Number(word) as PhotoSize));

/** A photo for Studio's own screens. */
export async function photoFile(photoId: string, size: PhotoSize): Promise<Response> {
  const [photo] = await db().select().from(t.shootPhotos).where(eq(t.shootPhotos.id, photoId));
  return photo ? send(photo, size, size === "original") : text("Not found", 404);
}

/** The shoots a client may see: theirs, shared with them, with photos in them. You see every one of theirs. */
const theirs = (who: Actor) =>
  and(
    eq(t.shoots.companyId, who.company.id),
    ne(t.shoots.status, "cancelled"),
    who.role === "studio" ? undefined : isNotNull(t.shoots.sharedAt),
  );

/** A photo for the client's album page. The page's own link is the key, and sign-in where their page asks for it. */
export async function clientPhoto(token: string, photoId: string, size: PhotoSize, request: Request) {
  const who = await reader(token, request);
  if (!who) return text("Not found", 404);
  const [row] = await db()
    .select({ photo: t.shootPhotos })
    .from(t.shootPhotos)
    .innerJoin(t.shoots, eq(t.shootPhotos.shootId, t.shoots.id))
    .where(and(eq(t.shootPhotos.id, photoId), theirs(who)));
  return row ? send(row.photo, size, size === "original") : text("Not found", 404);
}

/** A whole album as one zip of the files exactly as the photographer delivered them, streamed from the bucket. */
export async function clientZip(token: string, shootId: string, request: Request): Promise<Response> {
  const who = await reader(token, request);
  if (!who) return text("Not found", 404);
  const [shoot] = await db()
    .select()
    .from(t.shoots)
    .where(and(eq(t.shoots.id, shootId), theirs(who)));
  if (!shoot) return text("Not found", 404);
  const response = await zipOf(shoot, `${who.company.name} - ${shoot.title}`);
  if (who.role !== "studio") await record(who, "photos", `downloaded the photos of ${shoot.title}`);
  return response;
}

/** The same zip for you. */
export async function shootZip(shootId: string): Promise<Response> {
  const [shoot] = await db().select().from(t.shoots).where(eq(t.shoots.id, shootId));
  return shoot ? zipOf(shoot, shoot.title) : text("Not found", 404);
}

// ── The photographer's papers ────────────────────────────────────────────────────────────────────────────────────

const paper = async (body: string, signer: string, name: string): Promise<Response> => {
  const { signedPdf } = await import("./agreements.server.ts");
  return new Response((await signedPdf(body, [], signer)) as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${quoted(name)}.pdf"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
};

const studioDetails = async () => {
  const gmail = await import("./gmail.server.ts");
  const [me, google] = await Promise.all([profile(), gmail.connection()]);
  return { studio: me.studio, studioAddress: me.address, studioEmail: google?.email ?? "" };
};

/** The agreement a photographer signs once, as a page to print and sign. */
export async function agreementPaper(photographerId: string): Promise<Response> {
  const [who] = await db().select().from(t.photographers).where(eq(t.photographers.id, photographerId));
  if (!who) return text("Not found", 404);
  const body = photographerAgreement({ ...(await studioDetails()), photographer: who.name });
  return paper(body, who.name, `Photographer agreement - ${who.name}`);
}

/** The release for one shoot, as a page to print and sign. It needs to know who shot it and for whom. */
export async function releasePaper(shootId: string): Promise<Response> {
  const [row] = await db()
    .select({ shoot: t.shoots, photographer: t.photographers.name, client: t.companies.name })
    .from(t.shoots)
    .leftJoin(t.photographers, eq(t.shoots.photographerId, t.photographers.id))
    .leftJoin(t.companies, eq(t.shoots.companyId, t.companies.id))
    .where(eq(t.shoots.id, shootId));
  if (!row) return text("Not found", 404);
  if (!row.photographer || !row.client)
    return text("Choose the photographer and the client for this shoot first. The release names both.", 409);
  const [count] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(t.shootPhotos)
    .where(eq(t.shootPhotos.shootId, shootId));
  const { shoot } = row;
  const body = photoRelease({
    ...(await studioDetails()),
    photographer: row.photographer,
    client: row.client,
    shoot: shoot.title,
    when: shoot.day
      ? new Date(`${shoot.day}T12:00:00`).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : "",
    place: shoot.place ?? "",
    photos: count?.n ?? 0,
    fee: shoot.feeCents > 0 ? money(shoot.feeCents) : "",
  });
  return paper(body, row.photographer, `Photo release - ${shoot.title}`);
}

async function zipOf(shoot: typeof t.shoots.$inferSelect, name: string): Promise<Response> {
  const photos = await db()
    .select()
    .from(t.shootPhotos)
    .where(eq(t.shootPhotos.shootId, shoot.id))
    .orderBy(asc(t.shootPhotos.position));
  const files = bindings().FILES;
  const entries = photos.map((photo) => ({
    name: photo.name,
    bytes: photo.bytes,
    crc: photo.crc,
    at: photo.createdAt,
    body: async () => {
      const object = await files.get(keyOf(shoot.id, photo.id, "original"));
      if (!object) throw new Error(`The file of ${photo.name} is missing.`);
      return object.body as ReadableStream<Uint8Array>;
    },
  }));
  const length = zipLength(entries);
  return new Response(zipStream(entries).pipeThrough(new FixedLengthStream(length)), {
    headers: {
      "content-type": "application/zip",
      "content-length": String(length),
      "content-disposition": `attachment; filename="${quoted(name)}.zip"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

// ── What Studio's screens read and change ────────────────────────────────────────────────────────────────────────

const counts = {
  photos: sql<number>`(select count(*) from shoot_photos where shoot_photos.shootId = ${t.shoots.id})`,
  picked: sql<number>`(select count(*) from shoot_photos where shoot_photos.shootId = ${t.shoots.id} and shoot_photos.pick = 'pick')`,
  used: sql<number>`(select count(*) from shoot_photos where shoot_photos.shootId = ${t.shoots.id} and shoot_photos.siteFile is not null)`,
  paid: sql<number>`(select coalesce(sum(cents), 0) from expenses where expenses.shootId = ${t.shoots.id})`,
};

export async function listShoots(where?: { companyId?: string; photographerId?: string }) {
  return db()
    .select({
      id: t.shoots.id,
      title: t.shoots.title,
      kind: t.shoots.kind,
      status: t.shoots.status,
      day: t.shoots.day,
      feeCents: t.shoots.feeCents,
      priceCents: t.shoots.priceCents,
      coverId: t.shoots.coverId,
      sharedAt: t.shoots.sharedAt,
      createdAt: t.shoots.createdAt,
      companyId: t.shoots.companyId,
      companyName: t.companies.name,
      photographerId: t.shoots.photographerId,
      photographerName: t.photographers.name,
      ...counts,
    })
    .from(t.shoots)
    .leftJoin(t.companies, eq(t.shoots.companyId, t.companies.id))
    .leftJoin(t.photographers, eq(t.shoots.photographerId, t.photographers.id))
    .where(
      and(
        where?.companyId ? eq(t.shoots.companyId, where.companyId) : undefined,
        where?.photographerId ? eq(t.shoots.photographerId, where.photographerId) : undefined,
      ),
    )
    .orderBy(desc(sql`coalesce(${t.shoots.day}, '9999')`), desc(t.shoots.createdAt))
    .limit(500);
}

export async function getShoot(id: string) {
  const [row] = await db()
    .select({ shoot: t.shoots, ...counts })
    .from(t.shoots)
    .where(eq(t.shoots.id, id));
  const { shoot, ...totals } = found(row, "That shoot");
  const [company, photographer, photos, payments, quote, site] = await Promise.all([
    shoot.companyId
      ? db()
          .select({
            id: t.companies.id,
            name: t.companies.name,
            slug: t.companies.slug,
            token: t.companies.portalToken,
          })
          .from(t.companies)
          .where(eq(t.companies.id, shoot.companyId))
      : [],
    shoot.photographerId ? db().select().from(t.photographers).where(eq(t.photographers.id, shoot.photographerId)) : [],
    db().select().from(t.shootPhotos).where(eq(t.shootPhotos.shootId, id)).orderBy(asc(t.shootPhotos.position)),
    db().select().from(t.expenses).where(eq(t.expenses.shootId, id)).orderBy(asc(t.expenses.date)),
    shoot.quoteId
      ? db()
          .select({ id: t.quotes.id, status: t.quotes.status, title: t.quotes.title })
          .from(t.quotes)
          .where(eq(t.quotes.id, shoot.quoteId))
      : [],
    shoot.companyId
      ? db()
          .select({ id: t.sites.id, slug: t.sites.slug })
          .from(t.sites)
          .where(eq(t.sites.companyId, shoot.companyId))
          .orderBy(desc(t.sites.createdAt))
          .limit(1)
      : [],
  ]);
  return {
    shoot,
    ...totals,
    company: company[0] ?? null,
    photographer: photographer[0] ?? null,
    photos,
    payments,
    quote: quote[0] ?? null,
    site: site[0] ?? null,
  };
}

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();
const words = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);
const cents = z.number().int().min(0).max(100_000_00);

export const ShootValues = z.object({
  title: z.string().trim().min(1).max(200),
  companyId: z.string().nullable(),
  photographerId: z.string().nullable(),
  kind: z.enum(["site", "full", "portraits", "event", "other"]),
  status: z.enum(["planned", "booked", "shot", "delivered", "used", "cancelled"]),
  day,
  time: words(60),
  place: words(300),
  brief: words(10_000),
  feeCents: cents,
  priceCents: cents,
  releasedOn: day,
  coverId: z.string().nullable(),
  notes: words(10_000),
});

export async function createShoot(values: Partial<z.infer<typeof ShootValues>>) {
  let title = values.title;
  if (!title) {
    const [company] = values.companyId
      ? await db().select({ name: t.companies.name }).from(t.companies).where(eq(t.companies.id, values.companyId))
      : [];
    const kind = SHOOT_KINDS.find((one) => one.value === (values.kind ?? "site"))!.label.toLowerCase();
    title = company ? `${company.name} ${kind}` : `New ${kind}`;
  }
  const [made] = await db()
    .insert(t.shoots)
    .values({ ...values, title })
    .returning({ id: t.shoots.id });
  await log(values.companyId, "shoot", `Photo shoot planned: ${title}`);
  return { id: made!.id };
}

export async function updateShoot(id: string, values: Partial<z.infer<typeof ShootValues>>) {
  const [before] = await db().select().from(t.shoots).where(eq(t.shoots.id, id));
  found(before, "That shoot");
  await db()
    .update(t.shoots)
    .set({ ...values, updatedAt: Date.now() })
    .where(eq(t.shoots.id, id));
  if (values.status && values.status !== before!.status)
    await log(
      values.companyId ?? before!.companyId,
      "shoot",
      `Photo shoot ${values.status === "shot" ? "done" : values.status}: ${values.title ?? before!.title}`,
    );
}

/** Every file under a prefix, a thousand at a time, which is as many as the bucket lists or deletes at once. */
async function clear(prefix: string): Promise<void> {
  const files = bindings().FILES;
  for (;;) {
    const listed = await files.list({ prefix, limit: 1000 });
    if (listed.objects.length) await files.delete(listed.objects.map((one) => one.key));
    if (!listed.truncated) return;
  }
}

/** Removes a shoot and its photos for good. What was paid for it stays under Money, because it was still paid. */
export async function removeShoot(id: string): Promise<void> {
  const [shoot] = await db().select().from(t.shoots).where(eq(t.shoots.id, id));
  found(shoot, "That shoot");
  await clear(`shoots/${id}/`);
  await db().delete(t.shoots).where(eq(t.shoots.id, id));
  await log(shoot!.companyId, "shoot", `Photo shoot removed: ${shoot!.title}`);
}

export async function markPhotos(ids: string[], change: { pick?: "pick" | "skip" | null; shows?: string | null }) {
  if (!Object.keys(change).length) return;
  await db().update(t.shootPhotos).set(change).where(inArray(t.shootPhotos.id, ids));
}

export async function removePhotos(ids: string[]): Promise<void> {
  const rows = await db().select().from(t.shootPhotos).where(inArray(t.shootPhotos.id, ids));
  if (!rows.length) return;
  await bindings().FILES.delete(
    rows.flatMap((photo) => [
      keyOf(photo.shootId, photo.id, "original"),
      ...photo.sizes.map((width) => keyOf(photo.shootId, photo.id, width as PhotoSize)),
    ]),
  );
  await db().delete(t.shootPhotos).where(inArray(t.shootPhotos.id, ids));
  // A shoot whose cover was just removed takes its first remaining photo.
  for (const shootId of new Set(rows.map((photo) => photo.shootId))) {
    const [shoot] = await db().select({ coverId: t.shoots.coverId }).from(t.shoots).where(eq(t.shoots.id, shootId));
    if (!shoot?.coverId || !ids.includes(shoot.coverId)) continue;
    const [first] = await db()
      .select({ id: t.shootPhotos.id })
      .from(t.shootPhotos)
      .where(eq(t.shootPhotos.shootId, shootId))
      .orderBy(asc(t.shootPhotos.position))
      .limit(1);
    await db()
      .update(t.shoots)
      .set({ coverId: first?.id ?? null })
      .where(eq(t.shoots.id, shootId));
  }
}

/** Gives the client the album on their private page, or takes it away again. */
export async function shareShoot(id: string, on: boolean): Promise<void> {
  const [shoot] = await db().select().from(t.shoots).where(eq(t.shoots.id, id));
  found(shoot, "That shoot");
  if (!shoot!.companyId) throw new Problem("Choose the company this shoot is for first.");
  if (on) {
    const [company] = await db()
      .select({ token: t.companies.portalToken })
      .from(t.companies)
      .where(eq(t.companies.id, shoot!.companyId));
    if (!company?.token)
      await db().update(t.companies).set({ portalToken: secretToken() }).where(eq(t.companies.id, shoot!.companyId));
  }
  await db()
    .update(t.shoots)
    .set({ sharedAt: on ? Date.now() : null, updatedAt: Date.now() })
    .where(eq(t.shoots.id, id));
  await log(
    shoot!.companyId,
    "shoot",
    on ? `Album shared on the client page: ${shoot!.title}` : `Album taken off the client page: ${shoot!.title}`,
  );
}

/**
 * Puts the client's price for a shoot on a quote, so it is accepted and billed like any other extra work. `agreed`
 * means they already said yes to you, so it does not wait for them on the client page.
 */
export async function chargeShoot(id: string, agreed: boolean): Promise<void> {
  const [shoot] = await db().select().from(t.shoots).where(eq(t.shoots.id, id));
  found(shoot, "That shoot");
  if (!shoot!.companyId) throw new Problem("Choose the company this shoot is for first.");
  if (shoot!.priceCents <= 0) throw new Problem("Set what the client pays for this shoot first.");
  if (shoot!.quoteId) throw new Problem("This shoot is already on a quote.");
  const [made] = await db()
    .insert(t.quotes)
    .values({
      companyId: shoot!.companyId,
      title: shoot!.title,
      scope: [
        "A professional photo shoot of your business by a photographer we contract.",
        shootKind(shoot!.kind).covers,
        shoot!.day ? `Planned for ${shoot!.day}${shoot!.place ? ` at ${shoot!.place}` : ""}.` : "",
        "The finished photos are yours to use anywhere, and we put the best of them on your site.",
      ]
        .filter(Boolean)
        .join(" "),
      items: [{ label: shoot!.title, cents: shoot!.priceCents }],
      ...(agreed
        ? { status: "accepted", acceptedBy: "them, directly with you", acceptedAt: Date.now() }
        : { status: "sent" }),
    })
    .returning({ id: t.quotes.id });
  await db().update(t.shoots).set({ quoteId: made!.id, updatedAt: Date.now() }).where(eq(t.shoots.id, id));
  await log(
    shoot!.companyId,
    "quote",
    agreed ? `Photo shoot agreed: ${shoot!.title}` : `Quote ready on the client page: ${shoot!.title}`,
  );
}

// ── The client's album page ──────────────────────────────────────────────────────────────────────────────────────

/** The albums on a client's page: each shared shoot with its photos, oldest shoot last. */
export async function clientAlbums(who: Actor) {
  const shoots = await db()
    .select({
      id: t.shoots.id,
      title: t.shoots.title,
      day: t.shoots.day,
      sharedAt: t.shoots.sharedAt,
      photographer: t.photographers.name,
    })
    .from(t.shoots)
    .leftJoin(t.photographers, eq(t.shoots.photographerId, t.photographers.id))
    .where(theirs(who))
    .orderBy(desc(sql`coalesce(${t.shoots.day}, '')`), desc(t.shoots.createdAt));
  const photos = shoots.length
    ? await db()
        .select({
          id: t.shootPhotos.id,
          shootId: t.shootPhotos.shootId,
          name: t.shootPhotos.name,
          width: t.shootPhotos.width,
          height: t.shootPhotos.height,
          bytes: t.shootPhotos.bytes,
          onSite: sql<boolean>`${t.shootPhotos.siteFile} is not null`,
        })
        .from(t.shootPhotos)
        .where(
          inArray(
            t.shootPhotos.shootId,
            shoots.map((one) => one.id),
          ),
        )
        .orderBy(asc(t.shootPhotos.position))
    : [];
  return shoots
    .map((shoot) => ({
      ...shoot,
      // The database answers yes or no as 1 or 0.
      photos: photos
        .filter((photo) => photo.shootId === shoot.id)
        .map((photo) => ({ ...photo, onSite: !!photo.onSite })),
    }))
    .filter((shoot) => shoot.photos.length > 0);
}

// ── What a site build asks for ───────────────────────────────────────────────────────────────────────────────────

async function companyOf(slug: string): Promise<string | null> {
  const [site] = await db().select({ companyId: t.sites.companyId }).from(t.sites).where(eq(t.sites.slug, slug));
  if (site?.companyId) return site.companyId;
  const [company] = await db().select({ id: t.companies.id }).from(t.companies).where(eq(t.companies.slug, slug));
  return company?.id ?? null;
}

/**
 * The shoots of the company a site belongs to, for the sites repository: every photo you have not set aside, with
 * your picks marked. It is asked for by a signed request, which names the address it is for.
 */
export async function siteShoots(slug: string, request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return text("Use GET", 405);
  const refused = await signedBy(request, slug, `GET ${url.pathname}`);
  if (refused) return refused;
  const companyId = await companyOf(slug);
  if (!companyId) return text(`Studio has no company called ${slug}.`, 404);
  const shoots = await db()
    .select({
      id: t.shoots.id,
      title: t.shoots.title,
      kind: t.shoots.kind,
      day: t.shoots.day,
      place: t.shoots.place,
      brief: t.shoots.brief,
      releasedOn: t.shoots.releasedOn,
      photographer: t.photographers.name,
    })
    .from(t.shoots)
    .leftJoin(t.photographers, eq(t.shoots.photographerId, t.photographers.id))
    .where(and(eq(t.shoots.companyId, companyId), ne(t.shoots.status, "cancelled")))
    .orderBy(asc(t.shoots.createdAt));
  const photos = shoots.length
    ? await db()
        .select()
        .from(t.shootPhotos)
        .where(
          inArray(
            t.shootPhotos.shootId,
            shoots.map((one) => one.id),
          ),
        )
        .orderBy(asc(t.shootPhotos.position))
    : [];
  return json({
    // Photos the site still shows that you have since set aside: the next build must replace them.
    setAside: photos
      .filter((photo) => photo.pick === "skip" && photo.siteFile)
      .map(({ id, name, siteFile }) => ({ id, name, siteFile })),
    shoots: shoots.map((shoot) => ({
      ...shoot,
      photos: photos
        .filter((photo) => photo.shootId === shoot.id && photo.pick !== "skip")
        .map(({ id, name, width, height, bytes, pick, shows, siteFile }) => ({
          id,
          name,
          width,
          height,
          bytes,
          picked: pick === "pick",
          shows,
          siteFile,
        })),
    })),
  });
}

/** One photo for a site build, in a size for looking at or as delivered. */
export async function sitePhoto(slug: string, photoId: string, size: PhotoSize, request: Request, url: URL) {
  if (request.method !== "GET") return text("Use GET", 405);
  const refused = await signedBy(request, slug, `GET ${url.pathname}`);
  if (refused) return refused;
  const companyId = await companyOf(slug);
  const [row] = companyId
    ? await db()
        .select({ photo: t.shootPhotos, releasedOn: t.shoots.releasedOn, title: t.shoots.title })
        .from(t.shootPhotos)
        .innerJoin(t.shoots, eq(t.shootPhotos.shootId, t.shoots.id))
        .where(and(eq(t.shootPhotos.id, photoId), eq(t.shoots.companyId, companyId)))
    : [];
  if (!row) return text("Not found", 404);
  // A build may look at any photo, but the file a site publishes is only handed over once the photographer has
  // signed the photos over. A photo set aside is never handed over.
  if (size === "original" && !row.releasedOn)
    return text(`No release is recorded for "${row.title}". Record the day the photographer signed it first.`, 409);
  if (size === "original" && row.photo.pick === "skip") return text("That photo has been set aside.", 409);
  return send(row.photo, size, false);
}

const Used = z.object({
  photos: z
    .array(
      z.object({
        id: z.string().max(64),
        /** The file it is on the site, or nothing when the site no longer uses it. */
        file: z
          .string()
          .regex(/^[a-z0-9-]+\.(jpg|jpeg|png|webp|avif)$/)
          .nullable(),
        shows: z.string().max(600).optional(),
      }),
    )
    .max(MOST_PHOTOS),
});

/** The sites repository's word on which photos a site now uses, so Studio can show it and you can swap them. */
export async function siteUsed(slug: string, request: Request): Promise<Response> {
  if (request.method !== "POST") return text("Use POST", 405);
  const body = await request.text();
  if (body.length > 400_000) return text("Too large", 413);
  const refused = await signedBy(request, slug, body);
  if (refused) return refused;
  let note: z.infer<typeof Used>;
  try {
    note = Used.parse(JSON.parse(body));
  } catch {
    return text("That note is not in the expected form.", 400);
  }
  const companyId = await companyOf(slug);
  if (!companyId) return text(`Studio has no company called ${slug}.`, 404);
  const mine = await db()
    .select({ id: t.shootPhotos.id, shootId: t.shootPhotos.shootId })
    .from(t.shootPhotos)
    .innerJoin(t.shoots, eq(t.shootPhotos.shootId, t.shoots.id))
    .where(eq(t.shoots.companyId, companyId));
  const shootOf = new Map(mine.map((photo) => [photo.id, photo.shootId]));
  const touched = new Set<string>();
  for (const photo of note.photos) {
    const shootId = shootOf.get(photo.id);
    if (!shootId) continue;
    touched.add(shootId);
    await db()
      .update(t.shootPhotos)
      .set({ siteFile: photo.file, ...(photo.shows ? { shows: photo.shows } : {}) })
      .where(eq(t.shootPhotos.id, photo.id));
  }
  // A shoot is "on the site" while a site uses any of its photos, and goes back to delivered when none are left.
  for (const shootId of touched) {
    const [left] = await db()
      .select({ n: sql<number>`count(*)` })
      .from(t.shootPhotos)
      .where(and(eq(t.shootPhotos.shootId, shootId), isNotNull(t.shootPhotos.siteFile)));
    const [shoot] = await db().select().from(t.shoots).where(eq(t.shoots.id, shootId));
    if (!shoot) continue;
    const next = (left?.n ?? 0) > 0 ? "used" : shoot.status === "used" ? "delivered" : shoot.status;
    if (next === shoot.status) continue;
    await db().update(t.shoots).set({ status: next, updatedAt: Date.now() }).where(eq(t.shoots.id, shootId));
    if (next === "used")
      await log(companyId, "shoot", `Photos from the shoot are on the site: ${shoot.title}`, null, "Site builder");
  }
  return text("ok", 200);
}
