import { env } from "cloudflare:workers";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { companies, deals, events, intakes, notes, people, tasks } from "../db/schema.ts";
import { INTAKE_LIMITS, intakeKey, intakeNote, pictureType, readIntake } from "../lib/intake.ts";
import { credential } from "./connections.server.ts";
import { DASH_URL, db, found, Problem, profile } from "./core.server.ts";
import * as gmail from "./gmail.server.ts";
import { sameOrigin } from "./guard.ts";
import { tellJarvis } from "./jarvis.server.ts";

const say = (message: string, status: number) => Response.json({ message }, { status });

/**
 * Asks Cloudflare whether the visitor who sent the form passed its check. With no keys saved in
 * Settings there is no check, and the hidden field and the hourly limit are the only guards.
 */
export async function human(token: unknown, request: Request): Promise<boolean> {
  const secret = await credential("turnstileSecret");
  if (!secret) return true;
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  const asked = new FormData();
  asked.set("secret", secret);
  asked.set("response", token);
  const from = request.headers.get("cf-connecting-ip");
  if (from) asked.set("remoteip", from);
  try {
    const answer = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: asked,
      signal: AbortSignal.timeout(8000),
    });
    return ((await answer.json()) as { success?: boolean }).success === true;
  } catch (error) {
    // Cloudflare could not be reached. The other guards still apply, so a real person is not turned away.
    console.error("turnstile", error instanceof Error ? error.name : "failed");
    return true;
  }
}

/**
 * An enquiry from the form on the front page. It is kept as it was sent and shown on the Intake
 * screen. Anyone can send one, so it trusts nothing it is given and creates nothing else.
 */
export async function takeIntake(request: Request, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== "POST") return say("Use POST", 405);
  if (!sameOrigin(request)) return say("Please send this from the form on our site.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > INTAKE_LIMITS.totalBytes)
    return say("Those photos are too large together. Send fewer, or smaller ones.", 413);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return say("We could not read that. Please try again.", 400);
  }
  // A field people never see. Only bots fill it in, and they are told it worked.
  if (form.get("company_url")) return say("ok", 200);

  const read = readIntake((name) => form.get(name));
  if ("problem" in read) return say(read.problem, 400);
  const { intake } = read;

  if (!(await human(form.get("cf-turnstile-response"), request)))
    return say("We could not confirm you are a person. Reload the page and try again, or email us.", 403);

  const d = db();
  const [recent] = await d
    .select({ n: sql<number>`count(*)` })
    .from(intakes)
    .where(gt(intakes.createdAt, Date.now() - 3_600_000));
  if ((recent?.n ?? 0) >= INTAKE_LIMITS.anHour)
    return say("We are getting a lot of messages right now. Please email us instead.", 429);

  const photos: { bytes: Uint8Array; type: string }[] = [];
  for (const file of form.getAll("photos")) {
    if (typeof file === "string" || file.size === 0) continue;
    if (photos.length >= INTAKE_LIMITS.photos) break;
    if (file.size > INTAKE_LIMITS.photoBytes) return say(`"${file.name.slice(0, 60)}" is larger than 8 MB.`, 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = pictureType(bytes);
    if (!type) return say("Photos need to be JPEG, PNG or WebP files.", 400);
    photos.push({ bytes, type });
  }

  const id = crypto.randomUUID();
  await Promise.all(
    photos.map((p, n) => env.FILES.put(intakeKey(id, n), p.bytes, { httpMetadata: { contentType: p.type } })),
  );
  await d.insert(intakes).values({
    id,
    business: intake.business,
    kind: intake.kind,
    contact: intake.contact,
    email: intake.email,
    phone: intake.phone || null,
    city: intake.city || null,
    website: intake.website || null,
    wants: intake.wants,
    dislikes: intake.dislikes || null,
    photos: photos.length,
  });

  // A copy to the studio's own mailbox, so an enquiry is seen without opening Studio.
  ctx.waitUntil(
    (async () => {
      const me = await gmail.connection();
      if (!me?.email) return;
      await gmail.send({
        to: me.email,
        fromName: (await profile()).studio,
        subject: `New enquiry: ${intake.business}`,
        body: `${intakeNote(intake, photos.length)}\n\n${DASH_URL("/intake")}`,
      });
    })().catch((error: unknown) => console.error("intake notice", error)),
  );
  ctx.waitUntil(
    tellJarvis({
      title: `New enquiry: ${intake.business}`,
      detail: `${intake.contact} wrote through the front page${intake.city ? ` from ${intake.city}` : ""}${photos.length ? `, with ${photos.length} photo${photos.length === 1 ? "" : "s"}` : ""}. Enquiry ${id}, in intake_list.`,
      urgent: true,
    }),
  );
  return say("ok", 200);
}

/** Every enquiry, newest first. */
export const listIntakes = () => db().select().from(intakes).orderBy(desc(intakes.createdAt)).limit(300);

const one = async (id: string) =>
  found((await db().select().from(intakes).where(eq(intakes.id, id)))[0], "That enquiry");

/** Adds an enquiry to the pipeline: a company, the person who wrote, a deal, their words as a note, and a task. */
export async function addIntake(id: string): Promise<{ companyId: string }> {
  const row = await one(id);
  if (row.companyId) return { companyId: row.companyId };
  const d = db();
  const companyId = crypto.randomUUID();
  const intake = {
    business: row.business,
    kind: row.kind === "charity" ? ("charity" as const) : ("business" as const),
    contact: row.contact,
    email: row.email,
    phone: row.phone ?? "",
    city: row.city ?? "",
    website: row.website ?? "",
    wants: row.wants,
    dislikes: row.dislikes ?? "",
  };
  await d.batch([
    d.insert(companies).values({
      id: companyId,
      name: row.business,
      kind: intake.kind,
      website: row.website,
      email: row.email,
      phone: row.phone,
      city: row.city,
      introducedBy: "Front page form",
    }),
    d.insert(people).values({ name: row.contact, email: row.email, phone: row.phone, companyId }),
    d.insert(deals).values({
      name: `${row.business} website`,
      companyId,
      stage: "lead",
      nextStep: `Reply to ${row.contact}`,
      nextStepAt: Date.now(),
      position: Date.now(),
    }),
    d.insert(notes).values({ companyId, title: "Enquiry from the front page", body: intakeNote(intake, row.photos) }),
    d.insert(tasks).values({ companyId, title: `Reply to ${row.contact} at ${row.business}`, dueAt: Date.now() }),
    d.insert(events).values({
      companyId,
      kind: "intake",
      title: `${row.contact} asked about a website`,
      detail: row.wants.slice(0, 300),
      actor: row.contact,
      createdAt: row.createdAt,
    }),
    d.update(intakes).set({ status: "added", companyId }).where(eq(intakes.id, id)),
  ]);
  return { companyId };
}

/** Moves an enquiry to junk, or back. One already in the pipeline stays there. */
export async function markIntake(id: string, junk: boolean): Promise<void> {
  const row = await one(id);
  if (row.companyId) throw new Problem("That enquiry is already in the pipeline.");
  await db()
    .update(intakes)
    .set({ status: junk ? "junk" : "new" })
    .where(eq(intakes.id, id));
}

/** Removes junk for good, with its photos. Only junk can be removed. */
export async function clearJunk(ids?: string[]): Promise<number> {
  const d = db();
  const junk = and(eq(intakes.status, "junk"), ids ? inArray(intakes.id, ids) : undefined);
  const rows = await d.select({ id: intakes.id, photos: intakes.photos }).from(intakes).where(junk);
  const keys = rows.flatMap((r) => Array.from({ length: r.photos }, (_, n) => intakeKey(r.id, n)));
  if (keys.length) await env.FILES.delete(keys);
  if (rows.length) await d.delete(intakes).where(junk);
  return rows.length;
}

/** The photos sent with the enquiries that became this company. */
export async function intakePhotosOf(companyId: string): Promise<{ intake: string; n: number }[]> {
  const rows = await db()
    .select({ id: intakes.id, photos: intakes.photos })
    .from(intakes)
    .where(eq(intakes.companyId, companyId));
  return rows.flatMap((r) => Array.from({ length: r.photos }, (_, n) => ({ intake: r.id, n })));
}

/** One of those photos, for the signed-in owner only. */
export async function intakePhoto(id: string, n: number): Promise<Response> {
  const stored = await env.FILES.get(intakeKey(id, n));
  if (!stored) return new Response("Not found", { status: 404 });
  return new Response(stored.body as BodyInit, {
    headers: {
      "content-type": stored.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "private, max-age=3600",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
