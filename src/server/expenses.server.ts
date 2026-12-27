/**
 * What the business paid out, written down: a photographer paid in cash, a subscription, a domain. Stripe and the
 * ad ledgers hold what came in and what was passed on; this is everything else, so the tax worksheet can show it.
 *
 * A line is one payment on one day, with how it was paid and what proves it. Cash is as good as any other way once
 * it is recorded with a signed receipt.
 */
import { env } from "cloudflare:workers";
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { type Costs, costYear as sum } from "../lib/tax.ts";
import { db, found, Problem } from "./core.server.ts";

const files = () => (env as unknown as { FILES: R2Bucket }).FILES;
const text = (body: string, status: number) => new Response(body, { status });
const receiptKey = (id: string) => `expenses/${id}/receipt`;

const words = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);

export const ExpenseValues = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cents: z.number().int().min(1).max(1_000_000_00),
  kind: z.enum([
    "photography",
    "contractor",
    "software",
    "hosting",
    "advertising",
    "equipment",
    "travel",
    "fees",
    "other",
  ]),
  payee: z.string().trim().min(1).max(200),
  method: z.enum(["cash", "venmo", "zelle", "paypal", "check", "card", "bank", "other"]),
  reference: words(200),
  note: words(1000),
  photographerId: z.string().nullable(),
  shootId: z.string().nullable(),
  companyId: z.string().nullable(),
});

const rows = () =>
  db()
    .select({
      expense: t.expenses,
      photographerName: t.photographers.name,
      companyName: t.companies.name,
      shootTitle: t.shoots.title,
    })
    .from(t.expenses)
    .leftJoin(t.photographers, eq(t.expenses.photographerId, t.photographers.id))
    .leftJoin(t.companies, eq(t.expenses.companyId, t.companies.id))
    .leftJoin(t.shoots, eq(t.expenses.shootId, t.shoots.id));

/** A year's costs, newest first. A date is a day in words, so a year is everything that starts with it. */
export async function listExpenses(year: number) {
  const lines = await rows()
    .where(and(gte(t.expenses.date, `${year}-01-01`), lt(t.expenses.date, `${year + 1}-01-01`)))
    .orderBy(desc(t.expenses.date), desc(t.expenses.createdAt));
  return lines.map(({ expense, ...names }) => ({ ...expense, ...names }));
}

/** A payment to a photographer for a shoot carries the shoot's company, so a client's page of costs is whole. */
async function filled(values: z.infer<typeof ExpenseValues>) {
  if (!values.shootId) return values;
  const [shoot] = await db()
    .select({ companyId: t.shoots.companyId, photographerId: t.shoots.photographerId })
    .from(t.shoots)
    .where(eq(t.shoots.id, values.shootId));
  return {
    ...values,
    companyId: values.companyId ?? shoot?.companyId ?? null,
    photographerId: values.photographerId ?? shoot?.photographerId ?? null,
  };
}

export async function addExpense(values: z.infer<typeof ExpenseValues>): Promise<{ id: string }> {
  const [made] = await db()
    .insert(t.expenses)
    .values(await filled(values))
    .returning({ id: t.expenses.id });
  return { id: made!.id };
}

export async function updateExpense(id: string, values: Partial<z.infer<typeof ExpenseValues>>): Promise<void> {
  const [before] = await db().select().from(t.expenses).where(eq(t.expenses.id, id));
  found(before, "That expense");
  await db().update(t.expenses).set(values).where(eq(t.expenses.id, id));
}

export async function removeExpense(id: string): Promise<void> {
  await files().delete(receiptKey(id));
  await db().delete(t.expenses).where(eq(t.expenses.id, id));
}

const RECEIPTS = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/;
const MAX_RECEIPT = 15 * 1024 * 1024;

/** The receipt for one expense: a photo of a signed slip, a screenshot of the Venmo payment, a PDF invoice. */
export async function takeReceipt(id: string, request: Request, url: URL): Promise<Response> {
  if (request.method !== "POST") return text("Use POST", 405);
  const [expense] = await db().select({ id: t.expenses.id }).from(t.expenses).where(eq(t.expenses.id, id));
  if (!expense) throw new Problem("That expense no longer exists.");
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!RECEIPTS.test(type)) throw new Problem("A receipt is a photo (JPEG, PNG, HEIC) or a PDF.");
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) throw new Problem("No file was sent.");
  if (bytes.byteLength > MAX_RECEIPT) throw new Problem("That file is larger than 15 MB. Send a smaller copy.");
  await files().put(receiptKey(id), bytes, { httpMetadata: { contentType: type } });
  const name = (url.searchParams.get("name") ?? "receipt").replaceAll(/[^\w. ()-]/g, "_").slice(-120);
  await db().update(t.expenses).set({ receiptName: name, receiptType: type }).where(eq(t.expenses.id, id));
  return text("ok", 200);
}

export async function receiptFile(id: string): Promise<Response> {
  const [expense] = await db().select().from(t.expenses).where(eq(t.expenses.id, id));
  const object = expense?.receiptName ? await files().get(receiptKey(id)) : null;
  if (!expense || !object) return text("Not found", 404);
  return new Response(object.body, {
    headers: {
      "content-type": expense.receiptType ?? "application/octet-stream",
      "content-disposition": `inline; filename="${expense.receiptName}"`,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
      // A receipt is someone else's file: it is shown, and never allowed to run anything.
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

/** A year's costs added up for the tax worksheet, with everyone who was paid for their work. */
export async function costYear(year: number): Promise<Costs> {
  const lines = await db()
    .select({
      cents: t.expenses.cents,
      kind: t.expenses.kind,
      payee: t.expenses.payee,
      method: t.expenses.method,
      photographerId: t.expenses.photographerId,
      w9On: t.photographers.w9On,
    })
    .from(t.expenses)
    .leftJoin(t.photographers, eq(t.expenses.photographerId, t.photographers.id))
    .where(and(gte(t.expenses.date, `${year}-01-01`), lt(t.expenses.date, `${year + 1}-01-01`)))
    .orderBy(asc(t.expenses.date));
  return sum(lines, year);
}
