/**
 * Who is on a client's page, and what they may do there.
 *
 * Until a company is a client, its page works for whoever has the link, as it always has: a prospect should not have
 * to sign in to look at a preview. Once they are a client and someone there has been given a place on the page, the
 * link alone is not enough: each person signs in with a six-digit code sent to their own email address.
 *
 * Writing posts and managing photos always needs a signed-in person, client or not, because it changes their site.
 */
import { deleteCookie, getCookie as readCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { and, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";

import * as t from "../db/schema.ts";
import { authenticate, authModeFrom } from "../lib/auth.ts";
import { DAY } from "../lib/format.ts";
import { APP_URL, DASH_URL, db, log, Problem, profile, secretToken, sha256 } from "./core.server.ts";

export type Role = "owner" | "editor";
/** studio: you, looking at their page from Studio. link: someone with the private link, not signed in. */
export type Standing = Role | "studio" | "link";

export interface Actor {
  company: typeof t.companies.$inferSelect;
  personId: string | null;
  name: string;
  email: string | null;
  role: Standing;
}

/** Thrown when the page needs a signed-in person. The page shows the sign-in card when it sees this message. */
export const SIGN_IN = "Please sign in to continue.";

const SESSION = "portal_session";
/** Set from Studio's own screens when you open a client's page as yourself. Holds the company it is for. */
const AS_STUDIO = "portal_studio";
const SESSION_DAYS = 30;
const CODE_MINUTES = 15;
const secure = () => APP_URL().startsWith("https:");
const cookie = (maxAge: number) => ({ path: "/", httpOnly: true, sameSite: "lax" as const, secure: secure(), maxAge });

export async function companyByToken(token: string) {
  const [company] = await db().select().from(t.companies).where(eq(t.companies.portalToken, token));
  if (!company) throw new Problem("This link no longer works. Please ask for a new one.");
  return company;
}

/** Whether this company's page asks for sign-in: they are a client, and someone there can sign in. */
export async function locked(company: Actor["company"]): Promise<boolean> {
  if (!company.subscriptionStatus) return false;
  const [one] = await db()
    .select({ id: t.people.id })
    .from(t.people)
    .where(and(eq(t.people.companyId, company.id), isNotNull(t.people.portalRole)))
    .limit(1);
  return !!one;
}

/** A cookie read straight from a request, for the file addresses that are answered before a page is. */
const cookieOf = (request: Request) => (name: string) =>
  new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1];

async function signedIn(
  company: Actor["company"],
  request: Request = getRequest(),
  getCookie: (name: string) => string | undefined = readCookie,
): Promise<Actor | null> {
  // You, from Studio: signed in to Studio itself, and having opened this company's page from there.
  if (getCookie(AS_STUDIO) === company.id) {
    const me = await authenticate(request, authModeFrom(env.AUTH as string));
    if (me) return { company, personId: null, name: (await profile()).sender, email: me.email, role: "studio" };
  }
  const value = getCookie(SESSION);
  if (!value) return null;
  const [found] = await db()
    .select({ session: t.portalSessions, person: t.people })
    .from(t.portalSessions)
    .innerJoin(t.people, eq(t.portalSessions.personId, t.people.id))
    .where(
      and(
        eq(t.portalSessions.id, await sha256(value)),
        eq(t.portalSessions.companyId, company.id),
        gt(t.portalSessions.expiresAt, Date.now()),
      ),
    );
  // Their place may have been taken away since they signed in.
  if (!found || found.person.companyId !== company.id || !found.person.portalRole) return null;
  if (Date.now() - found.session.lastAt > DAY)
    await db().update(t.portalSessions).set({ lastAt: Date.now() }).where(eq(t.portalSessions.id, found.session.id));
  return {
    company,
    personId: found.person.id,
    name: found.person.name,
    email: found.person.email,
    role: found.person.portalRole,
  };
}

/**
 * Who is asking, for the page with this token.
 *   any      whoever may see the page: the link alone until it asks for sign-in
 *   account  the same, but not an editor: the agreement, the price, payment and billing are the owners' business
 *   content  a signed-in person (or you): writes posts, manages photos
 *   owner    a signed-in owner (or you): manages people
 */
export async function actor(token: string, need: "any" | "account" | "content" | "owner" = "any"): Promise<Actor> {
  const company = await companyByToken(token);
  const who = await signedIn(company);
  if (who) {
    if ((need === "owner" || need === "account") && who.role === "editor")
      throw new Problem("Only an owner of this account can do that.");
    return who;
  }
  if ((need === "any" || need === "account") && !(await locked(company)))
    return { company, personId: null, name: company.name, email: null, role: "link" };
  throw new Problem(SIGN_IN);
}

/**
 * The same question as `actor(token, "any")`, asked by a plain file address (a photo, an album download) where
 * there is no page to throw a message at: the company when the asker may read it, nothing otherwise.
 */
export async function reader(token: string, request: Request): Promise<Actor | null> {
  const [company] = await db().select().from(t.companies).where(eq(t.companies.portalToken, token));
  if (!company) return null;
  const who = await signedIn(company, request, cookieOf(request));
  if (who) return who;
  return (await locked(company)) ? null : { company, personId: null, name: company.name, email: null, role: "link" };
}

/** Adds a line to what the client sees under Activity, and to the company's timeline in Studio. */
export async function record(who: Actor, kind: string, what: string) {
  await db()
    .insert(t.activity)
    .values({ companyId: who.company.id, personId: who.personId, who: who.name, kind, what });
  await log(who.company.id, "client", `${who.name} ${what}`, null, who.name);
}

const memberByEmail = async (companyId: string, email: string) =>
  (
    await db()
      .select()
      .from(t.people)
      .where(
        and(
          eq(t.people.companyId, companyId),
          isNotNull(t.people.portalRole),
          sql`lower(${t.people.email}) = ${email.trim().toLowerCase()}`,
        ),
      )
      .limit(1)
  )[0];

interface Message {
  to: string;
  subject: string;
  text: string;
}

/** Sends one plain message from the sign-in address. While developing it is written to a file, not sent. */
export async function send(message: Message) {
  const bindings = env as unknown as {
    MAIL: { send(m: Message & { from: string }): Promise<unknown> };
    MAIL_FROM: string;
  };
  const me = await profile();
  await bindings.MAIL.send({ ...message, from: `${me.studio} <${bindings.MAIL_FROM}>` });
}

/**
 * Emails a sign-in code, when the address belongs to someone with a place on this page. It answers the same either
 * way, so the page cannot be used to find out who is on an account.
 */
export async function requestCode(token: string, email: string) {
  const company = await companyByToken(token);
  const person = await memberByEmail(company.id, email);
  if (!person?.email) return;
  const [recent] = await db()
    .select({ n: sql<number>`count(*)` })
    .from(t.portalCodes)
    .where(and(eq(t.portalCodes.personId, person.id), gt(t.portalCodes.createdAt, Date.now() - 60 * 60_000)));
  if ((recent?.n ?? 0) >= 6) return;
  // Six digits, each equally likely.
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
  const id = crypto.randomUUID();
  await db()
    .insert(t.portalCodes)
    .values({
      id,
      personId: person.id,
      codeHash: await sha256(`${id}:${code}`),
      expiresAt: Date.now() + CODE_MINUTES * 60_000,
    });
  const me = await profile();
  await send({
    to: person.email,
    subject: `${code} is your sign-in code for ${company.name}`,
    text: [
      `Hello ${person.name.split(" ")[0]},`,
      "",
      `Your sign-in code is ${code}`,
      "",
      `Type it on the page you have open. It works once, for the next ${CODE_MINUTES} minutes.`,
      "If you did not ask for this, you can ignore this email: nobody can sign in without the code.",
      "",
      me.sender,
      me.studio,
    ].join("\n"),
  });
}

async function openSession(personId: string, companyId: string) {
  const value = secretToken();
  await db()
    .insert(t.portalSessions)
    .values({
      id: await sha256(value),
      personId,
      companyId,
      agent: (getRequest().headers.get("user-agent") ?? "").slice(0, 200) || null,
      expiresAt: Date.now() + SESSION_DAYS * DAY,
    });
  setCookie(SESSION, value, cookie(SESSION_DAYS * 86_400));
}

/**
 * Keeps the person who signed the agreement on their page at the moment it starts asking for sign-in. Starting free
 * months takes no trip to Stripe, so without this the page they are reading would turn into a sign-in form under them.
 */
export async function staySignedIn(companyId: string) {
  const [signed] = await db()
    .select({ email: t.agreements.signerEmail })
    .from(t.agreements)
    .where(and(eq(t.agreements.companyId, companyId), eq(t.agreements.status, "signed")))
    .orderBy(desc(t.agreements.signedAt))
    .limit(1);
  if (!signed?.email) return;
  const [person] = await db()
    .select({ id: t.people.id })
    .from(t.people)
    .where(
      and(
        eq(t.people.companyId, companyId),
        isNotNull(t.people.portalRole),
        sql`lower(${t.people.email}) = ${signed.email.toLowerCase()}`,
      ),
    )
    .limit(1);
  if (person) await openSession(person.id, companyId);
}

/** Signs them in when the code is right. Five wrong guesses use the code up. */
export async function verifyCode(token: string, email: string, code: string) {
  const wrong = new Problem("That code is not right, or it has run out. Check it, or ask for a new one.");
  const company = await companyByToken(token);
  const person = await memberByEmail(company.id, email);
  if (!person) throw wrong;
  const [latest] = await db()
    .select()
    .from(t.portalCodes)
    .where(
      and(eq(t.portalCodes.personId, person.id), isNull(t.portalCodes.usedAt), gt(t.portalCodes.expiresAt, Date.now())),
    )
    .orderBy(desc(t.portalCodes.createdAt))
    .limit(1);
  if (!latest || latest.tries >= 5) throw wrong;
  if (latest.codeHash !== (await sha256(`${latest.id}:${code.replace(/\D/g, "")}`))) {
    await db()
      .update(t.portalCodes)
      .set({ tries: latest.tries + 1 })
      .where(eq(t.portalCodes.id, latest.id));
    throw wrong;
  }
  await db().update(t.portalCodes).set({ usedAt: Date.now() }).where(eq(t.portalCodes.id, latest.id));
  await openSession(person.id, company.id);
  await record(
    { company, personId: person.id, name: person.name, email: person.email, role: person.portalRole! },
    "signin",
    "signed in",
  );
}

/**
 * Ends the visit. Returns where to go next when it was you, from Studio: back to that company's page in Studio,
 * never to the client's page, which would count as them opening it.
 */
export async function signOut(): Promise<{ studio: string | null }> {
  const companyId = readCookie(AS_STUDIO);
  let studio: string | null = null;
  if (companyId && (await authenticate(getRequest(), authModeFrom(env.AUTH as string)).catch(() => null))) {
    const [company] = await db()
      .select({ slug: t.companies.slug })
      .from(t.companies)
      .where(eq(t.companies.id, companyId));
    studio = DASH_URL(company?.slug ? `/companies/${company.slug}` : "/companies");
  }
  const value = readCookie(SESSION);
  if (value)
    await db()
      .delete(t.portalSessions)
      .where(eq(t.portalSessions.id, await sha256(value)));
  deleteCookie(SESSION, { path: "/" });
  deleteCookie(AS_STUDIO, { path: "/" });
  return { studio };
}

/** You opening a client's page from Studio: marks this browser so the page knows it is you, for a day. */
export function enterAsStudio(companyId: string) {
  setCookie(AS_STUDIO, companyId, cookie(86_400));
}

/** Everyone with a place on the page, owners first. */
export const members = (companyId: string) =>
  db()
    .select({
      id: t.people.id,
      name: t.people.name,
      email: t.people.email,
      title: t.people.title,
      role: t.people.portalRole,
    })
    .from(t.people)
    .where(and(eq(t.people.companyId, companyId), isNotNull(t.people.portalRole)))
    .orderBy(desc(t.people.portalRole), t.people.name);

async function owners(companyId: string) {
  return (await members(companyId)).filter((person) => person.role === "owner");
}

/**
 * Gives someone a place on the page, or changes the one they have. They are found by email among the company's
 * people, and added to them when new. They are told by email the first time.
 */
export async function setMember(who: Actor, input: { name: string; email: string; role: Role }) {
  const email = input.email.trim().toLowerCase();
  const companyId = who.company.id;
  const [existing] = await db()
    .select()
    .from(t.people)
    .where(and(eq(t.people.companyId, companyId), sql`lower(${t.people.email}) = ${email}`))
    .limit(1);
  if (existing?.portalRole === "owner" && input.role !== "owner" && (await owners(companyId)).length === 1)
    throw new Problem("An account needs at least one owner. Make someone else an owner first.");
  const was = existing?.portalRole ?? null;
  if (existing)
    await db()
      .update(t.people)
      .set({ portalRole: input.role, name: input.name.trim() || existing.name, updatedAt: Date.now() })
      .where(eq(t.people.id, existing.id));
  else await db().insert(t.people).values({ companyId, name: input.name.trim(), email, portalRole: input.role });
  const name = input.name.trim() || existing?.name || email;
  if (was === input.role) return;
  await record(who, "people", was ? `made ${name} an ${input.role}` : `added ${name} as an ${input.role}`);
  if (was || !who.company.portalToken) return;
  await send({
    to: email,
    subject: `You can now update ${who.company.name}'s website`,
    text: [
      `Hello ${name.split(" ")[0]},`,
      "",
      `${who.name} added you to ${who.company.name}'s website account${input.role === "owner" ? " as an owner" : ""}.`,
      "Open this page and sign in with this email address. There is no password: a code is emailed to you each time.",
      "",
      `${APP_URL()}/portal/${who.company.portalToken}`,
      "",
      (await profile()).studio,
    ].join("\n"),
  }).catch((error: unknown) => console.error("invite not sent", error));
}

/** Takes someone's place away and signs them out everywhere. They stay among the company's people. */
export async function removeMember(who: Actor, personId: string) {
  const [person] = await db()
    .select()
    .from(t.people)
    .where(and(eq(t.people.id, personId), eq(t.people.companyId, who.company.id)));
  if (!person?.portalRole) return;
  if (person.portalRole === "owner" && (await owners(who.company.id)).length === 1)
    throw new Problem("An account needs at least one owner. Make someone else an owner first.");
  await db().update(t.people).set({ portalRole: null, updatedAt: Date.now() }).where(eq(t.people.id, personId));
  await db().delete(t.portalSessions).where(eq(t.portalSessions.personId, personId));
  await record(who, "people", `removed ${person.name}`);
}

/** The person who signs the agreement is the account's first owner, unless it already has one. */
export async function firstOwner(company: Actor["company"], name: string, email: string) {
  if ((await owners(company.id)).length) return;
  await setMember(
    { company: { ...company, portalToken: null }, personId: null, name: "Studio", email: null, role: "studio" },
    { name, email, role: "owner" },
  );
}

export const recentActivity = (companyId: string, limit = 100) =>
  db()
    .select({
      id: t.activity.id,
      who: t.activity.who,
      kind: t.activity.kind,
      what: t.activity.what,
      at: t.activity.createdAt,
    })
    .from(t.activity)
    .where(eq(t.activity.companyId, companyId))
    .orderBy(desc(t.activity.createdAt))
    .limit(limit);
