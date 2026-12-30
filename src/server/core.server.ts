import { env } from "cloudflare:workers";
import { and, desc, eq, gt, isNotNull, isNull, like, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import * as schema from "../db/schema.ts";
import { dashUrl } from "../lib/hosts.ts";
import { byAPerson, deviceOf, fromStudioBrowser, ONE_LOOK, OPENED } from "../lib/opens.ts";
import { HARD_DAILY_LIMIT } from "../lib/outreach.ts";

export const db = () => drizzle(env.DB, { schema });
export const APP_URL = () => (env.APP_URL as string).replace(/\/$/, "");
/** A dashboard screen's address, such as `/settings`, for emails and redirects. */
export const DASH_URL = (path: string) => dashUrl(APP_URL(), path);
/** The main address, where the public page is. While developing it is `site.localhost`. */
export const SITE_URL = () =>
  String((env as unknown as Record<string, unknown>).SITE_URL ?? "http://site.localhost:1440").replace(/\/$/, "");
/** Where a business looks at the site built for it: the preview address of its newest site that has one. */
export async function sitePreview(companyId: string): Promise<string | null> {
  const [site] = await db()
    .select({ preview: schema.sites.previewDeploy })
    .from(schema.sites)
    .where(and(eq(schema.sites.companyId, companyId), isNotNull(schema.sites.previewDeploy)))
    .orderBy(desc(schema.sites.createdAt))
    .limit(1);
  return site?.preview?.url ?? null;
}

export interface Profile {
  /** What clients see: the studio's name. */
  readonly studio: string;
  readonly sender: string;
  /** A postal address is required by law on first-contact email. */
  readonly address: string;
  /** A sentence or two on who the sender is, in their own words. Opens the first email. */
  readonly about: string;
  /** Shown under the name on outreach email, when set. */
  readonly phone?: string;
  readonly website?: string;
  readonly dailyLimit: number;
  readonly state: string;
  readonly cities: readonly string[];
}

const DEFAULT_PROFILE: Profile = {
  studio: "Stovold Studio",
  sender: "Morgan Stovold",
  address: "",
  about: "",
  dailyLimit: 5,
  state: "CA",
  cities: [
    "Benicia",
    "Vallejo",
    "Martinez",
    "Fairfield",
    "Concord",
    "Pleasant Hill",
    "Walnut Creek",
    "Vacaville",
    "Suisun City",
    "Napa",
  ],
};

export async function readSetting<T>(key: string): Promise<T | undefined> {
  const [row] = await db()
    .select()
    .from(schema.settings)
    .where(and(eq(schema.settings.workspaceId, "main"), eq(schema.settings.key, key)));
  return row?.value as T | undefined;
}

/** Saves a setting. Saving nothing removes it, since the column cannot hold an empty value. */
export async function writeSetting(key: string, value: unknown): Promise<void> {
  if (value === null || value === undefined) {
    await db()
      .delete(schema.settings)
      .where(and(eq(schema.settings.workspaceId, "main"), eq(schema.settings.key, key)));
    return;
  }
  await db()
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: [schema.settings.workspaceId, schema.settings.key], set: { value } });
}

export async function profile(): Promise<Profile> {
  const saved = { ...DEFAULT_PROFILE, ...(await readSetting<Partial<Profile>>("profile")) };
  return { ...saved, dailyLimit: Math.max(0, Math.min(HARD_DAILY_LIMIT, saved.dailyLimit)) };
}

/** Adds a line to a company's timeline. */
export async function log(
  companyId: string | null | undefined,
  kind: string,
  title: string,
  detail?: string | null,
  actor = "You",
) {
  await db()
    .insert(schema.events)
    .values({ companyId: companyId ?? null, kind, title, detail: detail ?? null, actor });
}

/**
 * A company opened a link sent to them: the preview of their site, or their own page. One line on their timeline
 * for each look, however many times the page is loaded during it. A look from a browser that has been signed in to
 * Studio is yours, and is not counted. Never throws: counting must not stand between
 * a person and the page they asked for.
 */
export async function opened(
  company: { id: string; name: string },
  what: keyof typeof OPENED,
  request: Request,
): Promise<void> {
  try {
    if (!byAPerson(request.method, request.headers) || fromStudioBrowser(request.headers)) return;
    const [recent] = await db()
      .select({ id: schema.events.id })
      .from(schema.events)
      .where(
        and(
          eq(schema.events.companyId, company.id),
          eq(schema.events.kind, OPENED[what]),
          gt(schema.events.createdAt, Date.now() - ONE_LOOK),
        ),
      )
      .limit(1);
    if (recent) return;
    await log(
      company.id,
      OPENED[what],
      what === "preview" ? "Opened the preview link" : "Opened their page",
      deviceOf(request.headers.get("user-agent") ?? ""),
      company.name,
    );
  } catch (error) {
    console.error("counting an open", error);
  }
}

/**
 * Puts a company on the Deals board the first time something real happens: they reply, approve a design or pay.
 * Before that there is no deal, and it starts with no price, because every price is agreed with the client.
 * Does nothing for a company that already has one.
 */
export async function firstDeal(companyId: string, stage: "talking" | "won") {
  const d = db();
  const [has] = await d
    .select({ id: schema.deals.id })
    .from(schema.deals)
    .where(eq(schema.deals.companyId, companyId))
    .limit(1);
  if (has) return;
  const [company] = await d
    .select({ name: schema.companies.name })
    .from(schema.companies)
    .where(eq(schema.companies.id, companyId));
  if (!company) return;
  await d.insert(schema.deals).values({ name: `${company.name} website`, companyId, stage, position: Date.now() });
}

/** An unguessable address part: 32 random bytes. */
export function secretToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function base64url(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export const fromBase64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function cipherKey() {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(env.SECRET_KEY)));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cipherKey(), new TextEncoder().encode(text));
  return `${base64url(iv)}.${base64url(new Uint8Array(data))}`;
}

export async function decrypt(sealed: string): Promise<string> {
  const [iv, data] = sealed.split(".");
  if (!iv || !data) throw new Error("The stored secret cannot be read.");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64url(iv) },
    await cipherKey(),
    fromBase64url(data),
  );
  return new TextDecoder().decode(plain);
}

/** A problem the person can act on. Its message is shown as it is. */
export class Problem extends Error {}

export function found<T>(value: T | undefined, what = "That record"): T {
  if (value === undefined) throw new Problem(`${what} no longer exists.`);
  return value;
}

/**
 * Ticks off the reminders a client's own next step has overtaken, so the task list never asks for something
 * that is already done. Each reminder is found by how its title starts.
 */
export async function settleTasks(companyId: string, ...starts: string[]): Promise<void> {
  await db()
    .update(schema.tasks)
    .set({ doneAt: Date.now() })
    .where(
      and(
        eq(schema.tasks.companyId, companyId),
        isNull(schema.tasks.doneAt),
        or(...starts.map((start) => like(schema.tasks.title, `${start}%`))),
      ),
    );
}
