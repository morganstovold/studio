/**
 * What Studio's screens and the client's album page call for photo shoots and for the costs under Money. The work
 * is in shoots.server.ts and expenses.server.ts; files themselves travel by plain addresses (see server.ts).
 */
import { createServerFn } from "@tanstack/react-start";
import { asc, sql } from "drizzle-orm";
import { z } from "zod";

import * as t from "../db/schema.ts";
import { db, profile } from "./core.server.ts";
import * as expenses from "./expenses.server.ts";
import { owner, visitor } from "./guard.ts";
import * as members from "./members.server.ts";
import * as shoots from "./shoots.server.ts";

const id = z.object({ id: z.string().max(64) });
const ids = z.array(z.string().max(64)).min(1).max(2000);

/** Every photographer, with how many shoots they have done and what they have been paid this year. */
export const listPhotographers = createServerFn({ method: "GET" })
  .middleware([owner])
  .handler(async () => {
    const year = new Date().getFullYear();
    return db()
      .select({
        photographer: t.photographers,
        shoots: sql<number>`(select count(*) from shoots where shoots.photographerId = ${t.photographers.id} and shoots.status != 'cancelled')`,
        paidThisYear: sql<number>`(select coalesce(sum(cents), 0) from expenses where expenses.photographerId = ${t.photographers.id} and expenses.date >= ${`${year}-01-01`})`,
      })
      .from(t.photographers)
      .orderBy(asc(t.photographers.name))
      .then((rows) => rows.map(({ photographer, ...totals }) => ({ ...photographer, ...totals })));
  });

export const listShoots = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ companyId: z.string().optional(), photographerId: z.string().optional() }).optional())
  .handler(({ data }) => shoots.listShoots(data ?? {}));

export const getShoot = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => shoots.getShoot(data.id));

export const createShoot = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(shoots.ShootValues.partial())
  .handler(({ data }) => shoots.createShoot(data));

export const updateShoot = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id.extend({ values: shoots.ShootValues.partial() }))
  .handler(({ data }) => shoots.updateShoot(data.id, data.values));

export const removeShoot = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => shoots.removeShoot(data.id));

export const markPhotos = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(
    z.object({
      ids,
      pick: z.enum(["pick", "skip"]).nullable().optional(),
      shows: z.string().trim().max(600).nullable().optional(),
    }),
  )
  .handler(({ data }) =>
    shoots.markPhotos(data.ids, {
      ...(data.pick !== undefined ? { pick: data.pick } : {}),
      ...(data.shows !== undefined ? { shows: data.shows || null } : {}),
    }),
  );

export const removePhotos = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ ids }))
  .handler(({ data }) => shoots.removePhotos(data.ids));

export const shareShoot = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id.extend({ on: z.boolean() }))
  .handler(({ data }) => shoots.shareShoot(data.id, data.on));

export const chargeShoot = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id.extend({ agreed: z.boolean() }))
  .handler(({ data }) => shoots.chargeShoot(data.id, data.agreed));

// ── Costs ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const listExpenses = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ year: z.number().int().min(2020).max(2100) }))
  .handler(async ({ data }) => ({
    year: data.year,
    lines: await expenses.listExpenses(data.year),
    costs: await expenses.costYear(data.year),
  }));

export const addExpense = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(expenses.ExpenseValues)
  .handler(({ data }) => expenses.addExpense(data));

export const updateExpense = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id.extend({ values: expenses.ExpenseValues.partial() }))
  .handler(({ data }) => expenses.updateExpense(data.id, data.values));

export const removeExpense = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(id)
  .handler(({ data }) => expenses.removeExpense(data.id));

// ── The client's album page ──────────────────────────────────────────────────────────────────────────────────────

/** A client's albums. The link is enough until their page asks for sign-in, as with the rest of their page. */
export const getAlbums = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token: z.string().regex(/^[\w-]{43}$/) }))
  .handler(async ({ data }) => {
    const who = await members.actor(data.token, "any");
    return {
      company: who.company.name,
      studio: (await profile()).studio,
      asStudio: who.role === "studio",
      albums: await shoots.clientAlbums(who),
    };
  });
