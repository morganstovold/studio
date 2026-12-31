import { and, eq, inArray, sql } from "drizzle-orm";

import { companies, deals, events, messages, people, prospects, suppressions, threads } from "../db/schema.ts";
import { asksToStop } from "../lib/outreach.ts";
import { credential, has } from "./connections.server.ts";
import {
  APP_URL,
  base64url,
  db,
  firstDeal,
  decrypt,
  encrypt,
  fromBase64url,
  log,
  Problem,
  readSetting,
  writeSetting,
} from "./core.server.ts";
import { tellJarvis } from "./jarvis.server.ts";

interface Connection {
  readonly email: string;
  /** Another of this mailbox's own addresses to write from. Empty means the main one. */
  readonly from?: string;
  readonly refreshToken: string;
  readonly historyId: string;
  readonly syncedAt?: number;
  readonly error?: string;
}

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
// Reading is needed to show replies and sending to send. Neither can delete or change mail.
const SCOPES = "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send";
const redirectUri = () => `${APP_URL()}/api/google/callback`;

export const googleReady = async () => (await has("googleId")) && (await has("googleSecret"));
export const connection = () => readSetting<Connection | null>("google");

export async function consentUrl(state: string): Promise<string> {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: await credential("googleId"),
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  })}`;
}

async function token(params: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: await credential("googleId"),
      client_secret: await credential("googleSecret"),
      ...params,
    }),
  });
  const body = (await response.json()) as { access_token?: string; refresh_token?: string; error?: string };
  if (!response.ok || !body.access_token) {
    throw new Problem(
      body.error === "invalid_grant"
        ? "Google signed Studio out. Connect Gmail again in Settings."
        : "Google refused the connection.",
    );
  }
  return body as { access_token: string; refresh_token?: string };
}

export async function connect(code: string): Promise<void> {
  const granted = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  if (!granted.refresh_token) throw new Problem("Google did not allow ongoing access. Try connecting again.");
  const who = await gmail<{ emailAddress: string; historyId: string }>(granted.access_token, "/profile");
  await writeSetting("google", {
    email: who.emailAddress.toLowerCase(),
    refreshToken: await encrypt(granted.refresh_token),
    historyId: who.historyId,
  } satisfies Connection);
}

async function access(): Promise<{ me: Connection; key: string }> {
  const me = await connection();
  if (!me) throw new Problem("Gmail is not connected. Connect it in Settings.");
  // The saved connection is sealed with this copy of Studio's own key, so it cannot be read by another
  // copy, or after that key has changed. Say so in Settings, where it can be disconnected and made again.
  const refresh = await decrypt(me.refreshToken).catch(() => undefined);
  if (refresh === undefined) {
    const unreadable = "The saved Gmail connection cannot be read. Disconnect it and connect Gmail again.";
    if (me.error !== unreadable) await update({ error: unreadable });
    throw new Problem(unreadable);
  }
  const { access_token } = await token({ grant_type: "refresh_token", refresh_token: refresh });
  return { me, key: access_token };
}

class GmailError extends Problem {
  constructor(readonly status: number) {
    super(`Gmail answered with an error (${status}). Try again in a minute.`);
  }
}

async function gmail<T>(key: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new GmailError(response.status);
  return (await response.json()) as T;
}

interface Part {
  readonly mimeType?: string;
  readonly filename?: string;
  readonly headers?: readonly { name: string; value: string }[];
  readonly body?: { data?: string; attachmentId?: string; size?: number };
  readonly parts?: readonly Part[];
}
interface Mail {
  readonly id: string;
  readonly threadId: string;
  readonly labelIds?: readonly string[];
  readonly internalDate: string;
  readonly payload: Part;
}

const header = (mail: Mail, name: string) =>
  mail.payload.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
const walk = (part: Part): Part[] => [part, ...(part.parts ?? []).flatMap(walk)];

export function addresses(value: string): { name: string; email: string }[] {
  return [...value.matchAll(/(?:"?([^"<>,]*)"?\s*)?<([^<>\s]+@[^<>\s]+)>|([^\s<>,;"]+@[^\s<>,;"]+)/g)].map((m) => ({
    name: (m[1] ?? "").trim(),
    email: (m[2] ?? m[3] ?? "").toLowerCase(),
  }));
}

function bodyOf(mail: Mail): string {
  const parts = walk(mail.payload);
  const read = (type: string) => {
    const data = parts.find((p) => p.mimeType === type && p.body?.data && !p.filename)?.body?.data;
    return data ? new TextDecoder().decode(fromBase64url(data)) : "";
  };
  // Only words are kept. An email's own HTML is never shown, so it cannot run or track anything.
  return (
    read("text/plain") ||
    read("text/html")
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
  )
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 60_000);
}

const lower = (column: unknown) => sql<string>`lower(${column})`;

/** Which company an address belongs to. */
async function companyFor(emails: string[]): Promise<string | undefined> {
  if (emails.length === 0) return undefined;
  const d = db();
  const [person] = await d
    .select({ id: people.companyId })
    .from(people)
    .where(and(inArray(lower(people.email), emails), sql`${people.companyId} is not null`))
    .limit(1);
  if (person?.id) return person.id;
  const [company] = await d
    .select({ id: companies.id })
    .from(companies)
    .where(inArray(lower(companies.email), emails))
    .limit(1);
  return company?.id;
}

const BOUNCE = /^(mailer-daemon|postmaster)@/i;
/** How old an incoming email may be and still be news for the assistant. */
const FRESH = 6 * 3_600_000;

async function keep(mail: Mail, me: Connection, labelled: boolean): Promise<boolean> {
  const d = db();
  const [known] = await d.select().from(messages).where(eq(messages.id, mail.id));
  if (known || mail.labelIds?.some((l) => l === "DRAFT" || l === "SPAM" || l === "TRASH" || l === "CHAT")) return false;

  const from = addresses(header(mail, "from"))[0] ?? { name: "", email: "unknown" };
  const to = addresses(`${header(mail, "to")}, ${header(mail, "cc")}`).map((a) => a.email);
  const ours = new Set([me.email, me.from]);
  const outbound = ours.has(from.email) || (mail.labelIds?.includes("SENT") ?? false);
  const [thread] = await d.select().from(threads).where(eq(threads.id, mail.threadId));
  const others = (outbound ? to : [from.email]).filter((e) => !ours.has(e));
  const companyId = thread?.companyId ?? (await companyFor(others));
  // Anything that is not about a contact stays out of the CRM, unless it was labelled "CRM" in Gmail.
  if (!thread && !companyId && !labelled) return false;

  const body = bodyOf(mail);
  const sentAt = Number(mail.internalDate);
  const direction = outbound ? "out" : "in";
  const subject = header(mail, "subject");
  const snippet = body.replace(/\s+/g, " ").slice(0, 160);
  const newest = !thread || sentAt >= thread.lastAt;
  await d
    .insert(threads)
    .values({
      id: mail.threadId,
      companyId: companyId ?? null,
      subject,
      snippet,
      lastAt: sentAt,
      lastDirection: direction,
      unread: !outbound,
    })
    .onConflictDoUpdate({
      target: threads.id,
      set: newest
        ? { snippet, lastAt: sentAt, lastDirection: direction, unread: !outbound, companyId: companyId ?? null }
        : { companyId: companyId ?? null },
    });
  const stored = await d
    .insert(messages)
    .values({
      id: mail.id,
      threadId: mail.threadId,
      direction,
      fromName: from.name,
      fromEmail: from.email,
      toEmails: to.join(", "),
      subject,
      body,
      messageIdHeader: header(mail, "message-id") || null,
      attachments: walk(mail.payload)
        .filter((p) => p.filename && p.body?.attachmentId)
        .map((p) => ({
          id: p.body!.attachmentId!,
          name: p.filename!,
          type: p.mimeType ?? "",
          size: p.body!.size ?? 0,
        })),
      sentAt,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  // Two checks can meet the same email at once. Only the one that stored it goes on to act on it.
  if (stored.length === 0) return false;
  if (!companyId) return true;

  await d.insert(events).values({
    companyId,
    kind: outbound ? "email_out" : "email_in",
    title: outbound ? `Emailed ${to[0] ?? "them"}` : `${from.name || from.email} emailed you`,
    detail: subject,
    actor: outbound ? "You" : from.name || from.email,
    createdAt: sentAt,
  });
  if (!outbound) {
    const automatic = /^(?!no\b)\S/i.test(header(mail, "auto-submitted"));
    await heard(companyId, from.email, subject, body, automatic);
    // Only mail that just came in: reading in a company's past mail must not announce every old letter.
    if (!automatic && !BOUNCE.test(from.email) && sentAt > Date.now() - FRESH) {
      const [company] = await d
        .select({ name: companies.name, status: companies.status })
        .from(companies)
        .where(eq(companies.id, companyId));
      await tellJarvis({
        title: `${company?.name ?? "A company"} replied`,
        detail: `${from.name || from.email} wrote${company?.status === "client" ? ", a client" : ""}. Conversation ${mail.threadId}, in inbox_get.`,
        urgent: false,
      });
    }
  }
  return true;
}

/** What an incoming email changes: a reply stops the follow-ups, a no or a bounce blocks the address. */
async function heard(companyId: string, email: string, subject: string, body: string, automatic: boolean) {
  const d = db();
  const [company] = await d.select().from(companies).where(eq(companies.id, companyId));
  // Only a company that came through outreach has follow-ups to stop.
  if (!company?.outreach) return;
  const waiting = company.outreach === "contacted" || company.outreach === "queued";
  if (BOUNCE.test(email)) {
    // "Delayed" means the server is still trying.
    if (waiting && company.email && !/delay/i.test(subject)) {
      await suppress(company.email, "Bounced");
      await log(companyId, "blocked", `${company.email} bounced and is now blocked`, null, "Studio");
    }
    return;
  }
  // An out-of-office note is nobody's answer.
  if (automatic) return;
  // Only from leads: a client who writes "don't email the old address" is not asking us to go away.
  if (company.status === "lead" && asksToStop(body)) {
    await suppress(email, "Asked us to stop");
    if (company.email && waiting) await suppress(company.email, "Asked us to stop");
    await log(companyId, "blocked", `${email} asked not to be contacted`, null, "Studio");
    await d
      .update(deals)
      .set({ stage: "not_now", updatedAt: Date.now() })
      .where(and(eq(deals.companyId, companyId), inArray(deals.stage, ["lead", "concept", "contacted"])));
    return;
  }
  if (waiting) {
    await d.update(companies).set({ outreach: "replied", nextTouchAt: null }).where(eq(companies.id, companyId));
    // A reply is the start of a conversation, which is when a deal first exists.
    await firstDeal(companyId, "talking");
    await d
      .update(deals)
      .set({ stage: "talking", updatedAt: Date.now() })
      .where(and(eq(deals.companyId, companyId), inArray(deals.stage, ["lead", "concept", "contacted"])));
  }
}

export async function suppress(email: string, reason: string) {
  const address = email.trim().toLowerCase();
  const d = db();
  await d.insert(suppressions).values({ email: address, reason }).onConflictDoNothing();
  // A company being written to at that address is set aside, and so is a lead in the lead finder that has it.
  await d
    .update(companies)
    .set({ outreach: "not_now", nextTouchAt: null })
    .where(and(eq(sql`lower(${companies.email})`, address), inArray(companies.outreach, ["queued", "contacted"])));
  await d
    .update(prospects)
    .set({ status: "not_now" })
    .where(and(eq(sql`lower(${prospects.email})`, address), eq(prospects.status, "new")));
}

export async function isSuppressed(email: string): Promise<boolean> {
  const rows = await db().select().from(suppressions).where(eq(suppressions.email, email.trim().toLowerCase()));
  return rows.length > 0;
}

const full = (key: string, id: string) => gmail<Mail>(key, `/messages/${id}?format=full`);

/** Changes part of the connection as it is now, so a choice made during a mail check is not lost. */
async function update(values: { [K in keyof Connection]?: Connection[K] | undefined }): Promise<void> {
  const now = await connection();
  // Nothing to update when Gmail was disconnected in the meantime.
  if (now) await writeSetting("google", { ...now, ...values });
}

/** The addresses Google has confirmed this mailbox may write from. */
export async function senders(): Promise<{ from: string; all: string[] }> {
  const { me, key } = await access();
  const { sendAs } = await gmail<{
    sendAs?: { sendAsEmail: string; isPrimary?: boolean; verificationStatus?: string }[];
  }>(key, "/settings/sendAs");
  const all = (sendAs ?? [])
    .filter((s) => s.isPrimary || s.verificationStatus === "accepted")
    .map((s) => s.sendAsEmail.toLowerCase());
  return { from: me.from ?? me.email, all: [...new Set([me.email, ...all])] };
}

export async function sendFrom(address: string): Promise<void> {
  const { all } = await senders();
  if (!all.includes(address)) throw new Problem("Gmail has not confirmed that address for this mailbox.");
  await update({ from: address });
}

/** The quick check while Studio is open. Leaves a broken connection to the regular check and to Settings. */
export async function syncSoon(): Promise<{ added: number }> {
  const me = await connection();
  if (!me || me.error || Date.now() - (me.syncedAt ?? 0) < 8000) return { added: 0 };
  return sync().catch((error: unknown) => {
    console.error("mail check", error);
    return { added: 0 };
  });
}

/** Brings in mail that arrived since last time. Safe to run twice: nothing is stored again. */
export async function sync(): Promise<{ added: number }> {
  const { me, key } = await access();
  try {
    const ids = new Set<string>();
    let newest = me.historyId;
    try {
      let page = "";
      do {
        const part = await gmail<{
          history?: { messagesAdded?: { message: { id: string } }[]; labelsAdded?: { message: { id: string } }[] }[];
          historyId: string;
          nextPageToken?: string;
        }>(
          key,
          `/history?startHistoryId=${me.historyId}&historyTypes=messageAdded&historyTypes=labelAdded&maxResults=500${page ? `&pageToken=${page}` : ""}`,
        );
        for (const entry of part.history ?? [])
          for (const item of [...(entry.messagesAdded ?? []), ...(entry.labelsAdded ?? [])]) ids.add(item.message.id);
        newest = part.historyId;
        page = part.nextPageToken ?? "";
      } while (page);
    } catch (error) {
      // Gmail forgets old history after a while. Read the last two weeks again instead.
      if (!(error instanceof GmailError) || error.status !== 404) throw error;
      newest = (await gmail<{ historyId: string }>(key, "/profile")).historyId;
      for (const id of await search(key, "newer_than:14d")) ids.add(id);
    }
    const added = await take(key, me, [...ids]);
    await update({ historyId: newest, syncedAt: Date.now(), error: undefined });
    return { added };
  } catch (error) {
    await update({ error: error instanceof Problem ? error.message : "Mail could not be read." });
    throw error;
  }
}

async function search(key: string, query: string): Promise<string[]> {
  const found = await gmail<{ messages?: { id: string }[] }>(
    key,
    `/messages?maxResults=200&q=${encodeURIComponent(query)}`,
  );
  return (found.messages ?? []).map((m) => m.id);
}

async function take(key: string, me: Connection, ids: string[]): Promise<number> {
  const { labels } = await gmail<{ labels?: { id: string; name: string }[] }>(key, "/labels");
  const crm = labels?.find((l) => l.name.toLowerCase() === "crm")?.id;
  const mails: Mail[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const batch = await Promise.all(
      ids.slice(i, i + 10).map((id) =>
        full(key, id).catch((error: unknown) => {
          if (error instanceof GmailError && error.status === 404) return undefined; // deleted since
          throw error;
        }),
      ),
    );
    mails.push(...batch.filter((m) => m !== undefined));
  }
  let added = 0;
  for (const mail of mails.toSorted((a, b) => Number(a.internalDate) - Number(b.internalDate))) {
    if (await keep(mail, me, crm !== undefined && (mail.labelIds?.includes(crm) ?? false))) added++;
  }
  return added;
}

/** Brings in earlier conversations with one company's contacts. */
export async function importPast(companyId: string): Promise<{ added: number }> {
  const d = db();
  const contacts = await d.select({ email: people.email }).from(people).where(eq(people.companyId, companyId));
  const [company] = await d.select({ email: companies.email }).from(companies).where(eq(companies.id, companyId));
  const emails = [
    ...new Set(
      [...contacts.map((c) => c.email), company?.email].filter(
        (e): e is string => Boolean(e) && /^[^\s"(){}]+$/.test(e!),
      ),
    ),
  ];
  if (emails.length === 0) throw new Problem("Add an email address to this company first.");
  const { me, key } = await access();
  const ids = await search(key, `{${emails.map((e) => `from:${e} to:${e}`).join(" ")}}`);
  return { added: await take(key, me, ids) };
}

const clean = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
const encoded = (value: string) => {
  const text = clean(value);
  // oxlint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  // Mail headers are limited to short lines, so long names are split into pieces.
  const pieces: string[] = [];
  let piece = "";
  for (const char of text) {
    if (new TextEncoder().encode(piece + char).length > 42) {
      pieces.push(piece);
      piece = "";
    }
    piece += char;
  }
  pieces.push(piece);
  return pieces.map((p) => `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(p)))}?=`).join("\r\n ");
};

/** A file to send along, as the browser read it. */
export interface Attached {
  readonly name: string;
  readonly type: string;
  /** Its bytes in base64. */
  readonly data: string;
}

/** The most that can ride along with one email, before encoding. Gmail's own ceiling is 25 MB after it. */
export const MAX_ATTACHED = 15_000_000;
const ADDRESS = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
const sizeOf = (base64: string) => Math.floor((base64.replace(/=+$/, "").length * 3) / 4);
const lines = (base64: string) => base64.replace(/.{76}/g, "$&\r\n");

export function mime(input: {
  from: string;
  fromName: string;
  to: string;
  cc?: readonly string[];
  subject: string;
  body: string;
  inReplyTo?: string | null;
  attachments?: readonly Attached[];
  /** Only for tests, so the output is the same every time. */
  boundary?: string;
}): string {
  const name = encoded(input.fromName.replace(/["\\]/g, ""));
  const bytes = new TextEncoder().encode(input.body.replace(/\r?\n/g, "\r\n"));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const text = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    lines(btoa(binary)),
  ];
  const files = input.attachments ?? [];
  const boundary = input.boundary ?? `studio-${crypto.randomUUID()}`;
  const cc = (input.cc ?? []).map(clean).filter(Boolean);
  return [
    `From: ${name.startsWith("=?") ? name : `"${name}"`} <${input.from}>`,
    `To: ${clean(input.to)}`,
    ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
    `Subject: ${encoded(input.subject)}`,
    ...(input.inReplyTo ? [`In-Reply-To: ${clean(input.inReplyTo)}`, `References: ${clean(input.inReplyTo)}`] : []),
    "MIME-Version: 1.0",
    ...(files.length === 0
      ? text
      : [
          `Content-Type: multipart/mixed; boundary="${boundary}"`,
          "",
          `--${boundary}`,
          ...text,
          ...files.flatMap((file) => {
            // A name cannot carry quotes or line breaks into the headers. The second form keeps accents.
            const plain =
              clean(file.name)
                .replace(/[^\x20-\x7e]/g, "_")
                .replace(/["\\]/g, "") || "file";
            const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : "application/octet-stream";
            return [
              `--${boundary}`,
              `Content-Type: ${type}; name="${plain}"`,
              `Content-Disposition: attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(clean(file.name) || "file")}`,
              "Content-Transfer-Encoding: base64",
              "",
              lines(file.data.replace(/[^A-Za-z0-9+/=]/g, "")),
            ];
          }),
          `--${boundary}--`,
        ]),
  ].join("\r\n");
}

/** Sends from the connected mailbox and files the message under its company. */
export async function send(input: {
  to: string;
  cc?: readonly string[];
  subject: string;
  body: string;
  fromName: string;
  threadId?: string;
  attachments?: readonly Attached[];
}): Promise<string> {
  const to = input.to.trim().toLowerCase();
  if (!ADDRESS.test(to)) throw new Problem("That email address does not look right.");
  const cc = [...new Set((input.cc ?? []).map((one) => one.trim().toLowerCase()).filter(Boolean))].filter(
    (one) => one !== to,
  );
  const wrong = cc.find((one) => !ADDRESS.test(one));
  if (wrong) throw new Problem(`The copy address ${wrong} does not look right.`);
  if (!input.body.trim()) throw new Problem("Write a message first.");
  const files = input.attachments ?? [];
  if (files.reduce((sum, file) => sum + sizeOf(file.data), 0) > MAX_ATTACHED)
    throw new Problem("Those files are too large to email together. Keep them under 15 MB in all.");
  const { me, key } = await access();
  const [last] = input.threadId
    ? await db()
        .select()
        .from(messages)
        .where(eq(messages.threadId, input.threadId))
        .orderBy(sql`${messages.sentAt} desc`)
        .limit(1)
    : [];
  const raw = mime({
    from: me.from ?? me.email,
    fromName: input.fromName,
    to,
    cc,
    subject: input.subject,
    body: input.body,
    inReplyTo: last?.messageIdHeader ?? null,
    attachments: files,
  });
  const sent = files.length
    ? await upload(key, raw, input.threadId)
    : await gmail<{ id: string; threadId: string }>(key, "/messages/send", {
        raw: base64url(new TextEncoder().encode(raw)),
        ...(input.threadId ? { threadId: input.threadId } : {}),
      });
  // The email is out. If filing it fails now, the next sync picks it up, so never report a failed send.
  try {
    await keep(await full(key, sent.id), me, true);
  } catch (error) {
    console.error("sent, but not filed yet", error);
  }
  return sent.threadId;
}

/** An email with files goes up whole, as Gmail asks for anything large: its details first, then the message itself. */
async function upload(key: string, raw: string, threadId?: string): Promise<{ id: string; threadId: string }> {
  const boundary = `upload-${crypto.randomUUID()}`;
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(threadId ? { threadId } : {}),
    `--${boundary}`,
    "Content-Type: message/rfc822",
    "",
    raw,
    `--${boundary}--`,
  ].join("\r\n");
  const response = await fetch(`${API.replace("/gmail/v1/", "/upload/gmail/v1/")}/messages/send?uploadType=multipart`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": `multipart/related; boundary="${boundary}"` },
    body,
  });
  if (!response.ok) throw new GmailError(response.status);
  return (await response.json()) as { id: string; threadId: string };
}

export async function attachment(messageId: string, attachmentId: string): Promise<Uint8Array> {
  const { key } = await access();
  const { data } = await gmail<{ data: string }>(
    key,
    `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );
  return fromBase64url(data);
}
