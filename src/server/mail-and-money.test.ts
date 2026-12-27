import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import type Stripe from "stripe";

/** Enough of D1 for Drizzle, on top of a real SQLite database with the real migrations. */
function d1(db: Database) {
  const prepare = (query: string, values: unknown[] = []) => {
    const run = () => db.query(query);
    return {
      query,
      values,
      bind: (...next: unknown[]) => prepare(query, next),
      all: async () => ({ results: run().all(...(values as [])), success: true, meta: {} }),
      raw: async () => run().values(...(values as [])),
      first: async () => run().get(...(values as [])),
      run: async () => ({ results: [], success: true, meta: { changes: run().run(...(values as [])).changes } }),
    };
  };
  return { prepare, batch: async (list: ReturnType<typeof prepare>[]) => Promise.all(list.map((s) => s.all())) };
}

const env: Record<string, unknown> = {
  SECRET_KEY: "test",
  APP_URL: "http://localhost:1440",
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
};
await mock.module("cloudflare:workers", () => ({ env }));
const core = await import("./core.server.ts");
const gmail = await import("./gmail.server.ts");
const places = await import("./places.server.ts");
const find = await import("./prospects.server.ts");
const { adsCheckout, handle, webhook } = await import("./stripe.server.ts");
const ads = await import("./ads.server.ts");
const { balanceOf, stepProblem } = await import("../lib/ads.ts");
const t = await import("../db/schema.ts");

const ME = "morgan@example.com";
interface Fake {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject?: string;
  body: string;
  labels?: string[];
  auto?: string;
}
let mailbox: Fake[] = [];
let fresh: string[] = [];
let sentRaw: string[] = [];
let stripeState: Record<string, unknown> = {};
let historyGone = false;

const b64 = (text: string) => core.base64url(new TextEncoder().encode(text));
const asMail = (m: Fake) => ({
  id: m.id,
  threadId: m.threadId,
  labelIds: m.labels ?? ["INBOX"],
  internalDate: String(1_790_000_000_000 + mailbox.indexOf(m) * 1000),
  payload: {
    mimeType: "multipart/mixed",
    headers: [
      { name: "From", value: m.from },
      { name: "To", value: m.to },
      { name: "Subject", value: m.subject ?? "Hello" },
      { name: "Message-ID", value: `<${m.id}@x>` },
      ...(m.auto ? [{ name: "Auto-Submitted", value: m.auto }] : []),
    ],
    parts: [
      { mimeType: "text/plain", body: { data: b64(m.body) } },
      { mimeType: "image/png", filename: "logo.png", body: { attachmentId: "att", size: 10 } },
    ],
  },
});

const json = (body: unknown, status = 200) => Response.json(body, { status });

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "oauth2.googleapis.com") return json({ access_token: "key" });
  if (url.hostname === "api.stripe.com") return json(stripeState[url.pathname.split("/").at(-1)!] ?? {}, 200);
  const path = url.pathname.replace("/gmail/v1/users/me", "");
  if (path === "/profile") return json({ emailAddress: ME, historyId: "900" });
  if (path === "/labels") return json({ labels: [{ id: "L1", name: "CRM" }] });
  if (path === "/history")
    return historyGone
      ? json({}, 404)
      : json({ historyId: "200", history: [{ messagesAdded: fresh.map((id) => ({ message: { id } })) }] });
  if (path === "/messages") return json({ messages: mailbox.map(({ id }) => ({ id })) });
  if (path === "/messages/send") {
    const { raw, threadId } = JSON.parse(String(init?.body)) as { raw: string; threadId?: string };
    const text = new TextDecoder().decode(core.fromBase64url(raw));
    sentRaw.push(text);
    const id = `sent${sentRaw.length}`;
    const m = {
      id,
      threadId: threadId ?? `t-${id}`,
      from: `"Morgan" <${ME}>`,
      to: /^To: (.+)\r$/m.exec(text)![1]!,
      body: "sent body",
      labels: ["SENT"],
    };
    mailbox.push(m);
    return json({ id, threadId: m.threadId });
  }
  const found = mailbox.find((m) => path === `/messages/${m.id}`);
  return found ? json(asMail(found)) : json({}, 404);
}) as typeof fetch;

async function receive(m: Omit<Fake, "id"> & { id?: string }) {
  const mail = { id: `m${mailbox.length + 1}`, ...m };
  mailbox.push(mail);
  fresh = [mail.id];
  return gmail.sync();
}

let lead = "";
let company = "";
const prospect = () => find.getProspect(lead);
/** The company the lead became, which is where its outreach is kept. */
const won = async () => (await core.db().select().from(t.companies).where(eq(t.companies.id, company)))[0]!;
const deal = async () => (await core.db().select().from(t.deals))[0]!;

beforeEach(async () => {
  const sqlite = new Database(":memory:");
  for (const file of readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .toSorted()) {
    for (const part of readFileSync(`migrations/${file}`, "utf8").split("--> statement-breakpoint"))
      if (part.trim()) sqlite.run(part);
  }
  sqlite.run("PRAGMA foreign_keys = ON");
  env.DB = d1(sqlite);
  mailbox = [];
  fresh = [];
  sentRaw = [];
  stripeState = {};
  historyGone = false;
  await core.writeSetting("profile", { address: "PO Box 1, Benicia", sender: "Morgan" });
  await core.writeSetting("google", { email: ME, refreshToken: await core.encrypt("refresh"), historyId: "100" });
  const [row] = await core
    .db()
    .insert(t.prospects)
    .values({ name: "Harbor Pantry", email: "dana@harbor.example", contactName: "Dana Reyes" })
    .returning();
  lead = row!.id;
  company = await find.promote(lead);
});

const outreach = () => find.sendOutreach(company, "A website for Harbor Pantry", "Hi Dana, would a call help?");
const reply = (body: string, more: Partial<Fake> = {}) =>
  receive({ threadId: "t-sent1", from: "Dana Reyes <dana@harbor.example>", to: ME, body, ...more });

describe("outreach", () => {
  test("sends with the address and opt-out line, files it, and plans a follow-up", async () => {
    await outreach();
    const body = new TextDecoder().decode(
      Uint8Array.from(atob(sentRaw[0]!.split("\r\n\r\n")[1]!.replace(/\s/g, "")), (c) => c.charCodeAt(0)),
    );
    expect(body).toContain("PO Box 1, Benicia");
    expect(body).toContain("no thanks");
    expect(await won()).toMatchObject({ outreach: "contacted", touches: 1 });
    // The lead only says that it became a company.
    expect(await prospect()).toMatchObject({ status: "company", touches: 0, companyId: company });
    // Nothing has come back yet, so there is no deal.
    expect(await core.db().select().from(t.deals)).toHaveLength(0);
    expect(await core.db().select().from(t.threads)).toMatchObject([{ companyId: company, lastDirection: "out" }]);
  });
  test("stops at the daily limit, and after three emails", async () => {
    await core.writeSetting("profile", { address: "PO Box 1", sender: "Morgan", dailyLimit: 1 });
    await outreach();
    await expect(outreach()).rejects.toThrow("limit of 1");
    await core.writeSetting("profile", { address: "PO Box 1", sender: "Morgan", dailyLimit: 10 });
    await outreach();
    await outreach();
    await expect(outreach()).rejects.toThrow("three times");
    expect(sentRaw).toHaveLength(3);
  });
  test("copies and files ride along, and a file name cannot add headers", () => {
    const mail = gmail.mime({
      from: "me@x.example",
      fromName: "Morgan",
      to: "a@b.example",
      cc: ["c@d.example", "e@f.example\r\nBcc: spy@x.example"],
      subject: "Photos",
      body: "Here they are.",
      attachments: [{ name: 'menü "final".pdf\r\nX-Bad: 1', type: "application/pdf", data: "aGVsbG8=" }],
      boundary: "B",
    });
    expect(mail).toContain("Cc: c@d.example, e@f.example Bcc: spy@x.example\r\n");
    expect(mail).not.toMatch(/\r\nBcc:|\r\nX-Bad:/);
    expect(mail).toContain('Content-Type: multipart/mixed; boundary="B"');
    expect(mail).toContain('filename="men_ final.pdf X-Bad: 1"');
    expect(mail).toContain("filename*=UTF-8''men%C3%BC%20%22final%22.pdf%20X-Bad%3A%201");
    expect(mail).toContain("\r\n\r\naGVsbG8=\r\n--B--");
    // Without files it stays the plain message it always was.
    expect(
      gmail.mime({ from: "me@x.example", fromName: "M", to: "a@b.example", subject: "s", body: "b" }),
    ).not.toContain("multipart");
  });
  test("a subject cannot add its own headers", async () => {
    await gmail.send({ to: "a@b.example", subject: "Hi\r\nBcc: spy@x.example", body: "x", fromName: "M" });
    expect(sentRaw[0]).not.toMatch(/^Bcc:/m);
    await expect(
      gmail.send({ to: "a@b.example\r\nBcc: c@d.example", subject: "x", body: "x", fromName: "M" }),
    ).rejects.toThrow();
  });
});

describe("a lead that became a company", () => {
  test("starts with the first email to send, greets the lead's contact, and is made once", async () => {
    expect(await won()).toMatchObject({ outreach: "queued", touches: 0, contactName: "Dana Reyes" });
    expect(await find.promote(lead)).toBe(company);
    expect(await core.db().select().from(t.companies)).toHaveLength(1);
    expect((await find.draft(company)).body).toStartWith("Hi Dana,");
  });
  test("the email greets whoever the company says to write to", async () => {
    await core.db().update(t.companies).set({ contactName: "Sam Ortiz", knownAs: "The Pantry" });
    const made = await find.draft(company);
    expect(made.body).toStartWith("Hi Sam,");
    expect(made.subject).toContain("The Pantry");
  });
  test("a call counts as a touch, and three unanswered set it aside", async () => {
    await find.logTouch(company, "call", "Left a message");
    expect(await won()).toMatchObject({ outreach: "contacted", touches: 1 });
    await outreach();
    await outreach();
    await find.retireQuiet();
    expect((await won()).outreach).toBe("contacted");
    await core
      .db()
      .update(t.companies)
      .set({ nextTouchAt: Date.now() - 1 });
    await find.retireQuiet();
    expect(await won()).toMatchObject({ outreach: "not_now", nextTouchAt: null, touches: 3 });
    await expect(outreach()).rejects.toThrow("set aside");
  });
  test("setting aside and putting back change the company and go on its timeline", async () => {
    await outreach();
    await find.setOutreach(company, "not_now");
    expect(await won()).toMatchObject({ outreach: "not_now", nextTouchAt: null });
    await find.setOutreach(company, "queued");
    expect((await won()).outreach).toBe("queued");
    const events = (await core.db().select().from(t.events)).filter((e) => ["blocked", "reopened"].includes(e.kind));
    expect(events.map((e) => [e.kind, e.title]).toSorted()).toEqual([
      ["blocked", "Set aside"],
      ["reopened", "Put back in outreach"],
    ]);
    expect(events.every((e) => e.companyId === company)).toBe(true);
  });
  test("deleting the company leaves its lead set aside in the lead finder", async () => {
    await find.releaseLeads([company]);
    await core.db().delete(t.companies).where(eq(t.companies.id, company));
    expect(await prospect()).toMatchObject({ status: "not_now", companyId: null });
  });
});

describe("incoming mail", () => {
  test("a reply stops the follow-ups and moves the deal on", async () => {
    await outreach();
    await reply("Yes please, call me Thursday.");
    expect(await won()).toMatchObject({ outreach: "replied", nextTouchAt: null });
    // The reply is what makes the deal, and it starts with no price.
    expect(await deal()).toMatchObject({ stage: "talking", monthly: 0, setup: 0 });
    expect((await core.db().select().from(t.threads))[0]).toMatchObject({ unread: true, lastDirection: "in" });
    await expect(outreach()).rejects.toThrow("already replied");
  });
  test("a no blocks the address for good", async () => {
    await outreach();
    await reply("No thanks, we are fine.");
    expect(await gmail.isSuppressed("Dana@harbor.example")).toBe(true);
    expect(await won()).toMatchObject({ outreach: "not_now", nextTouchAt: null });
    expect(await core.db().select().from(t.deals)).toHaveLength(0);
    await expect(find.setOutreach(company, "queued")).rejects.toThrow("asked not to be contacted");
  });
  test("our own footer quoted by Outlook is not a no", async () => {
    await outreach();
    await reply(
      "Sounds good!\n\nFrom: Morgan <morgan@example.com>\nSent: Monday\nTo: Dana\n\nNot interested? Reply “no thanks” and I won't write again.",
    );
    expect(await gmail.isSuppressed("dana@harbor.example")).toBe(false);
    expect((await won()).outreach).toBe("replied");
    expect((await reply("Great. Not interested? Reply “no thanks” and I won't write again.")).added).toBe(1);
    expect(await gmail.isSuppressed("dana@harbor.example")).toBe(false);
  });
  test("a client is never blocked by a turn of phrase", async () => {
    await core.db().update(t.companies).set({ status: "client" });
    await reply("Please don't email the old address any more.");
    expect(await gmail.isSuppressed("dana@harbor.example")).toBe(false);
  });
  test("bounces block, delays and out-of-office notes change nothing", async () => {
    await outreach();
    await reply("Still trying", {
      from: "mailer-daemon@googlemail.com",
      subject: "Delivery Status Notification (Delay)",
    });
    await reply("I am away", { auto: "auto-replied" });
    expect((await won()).outreach).toBe("contacted");
    await reply("Address not found", {
      from: "mailer-daemon@googlemail.com",
      subject: "Delivery Status Notification (Failure)",
    });
    expect(await gmail.isSuppressed("dana@harbor.example")).toBe(true);
    expect((await won()).outreach).toBe("not_now");
  });
  test("personal mail stays out, unless it is labelled CRM", async () => {
    expect((await receive({ threadId: "p", from: "friend@example.net", to: ME, body: "Dinner?" })).added).toBe(0);
    expect(
      (await receive({ threadId: "q", from: "new@example.net", to: ME, body: "Website?", labels: ["INBOX", "L1"] }))
        .added,
    ).toBe(1);
    expect(await core.db().select().from(t.messages)).toHaveLength(1);
  });
  test("the quick check brings a reply in, waits its turn, and stays quiet when Gmail fails", async () => {
    await outreach();
    mailbox.push({ id: "quick", threadId: "t-sent1", from: "dana@harbor.example", to: ME, body: "Yes" });
    fresh = ["quick"];
    expect((await gmail.syncSoon()).added).toBe(1);
    expect((await gmail.syncSoon()).added).toBe(0);
    await core.writeSetting("google", { ...(await gmail.connection()), refreshToken: "broken", syncedAt: 0 });
    expect(await gmail.syncSoon()).toEqual({ added: 0 });
  });
  test("two checks at the same moment act on a reply once", async () => {
    await outreach();
    mailbox.push({ id: "both", threadId: "t-sent1", from: "dana@harbor.example", to: ME, body: "Yes" });
    fresh = ["both"];
    const [a, b] = await Promise.all([gmail.sync(), gmail.sync()]);
    expect(a.added + b.added).toBe(1);
    const events = await core.db().select().from(t.events);
    expect(events.filter((e) => e.kind === "email_in")).toHaveLength(1);
  });
  test("nothing is stored twice, even when Gmail has forgotten the history", async () => {
    await reply("Hello", { threadId: "z" });
    historyGone = true;
    expect((await gmail.sync()).added).toBe(0);
    expect(await core.db().select().from(t.messages)).toHaveLength(1);
    expect((await gmail.connection())?.historyId).toBe("900");
  });
});

const place = (placeId: string, name: string, host: string) => ({
  name,
  kind: "business" as const,
  category: "Home and trades",
  leaf: "plumbing",
  placeId,
  website: `https://${host}`,
  host,
  email: null,
  phone: null,
  address: null,
  city: "Napa",
  confidence: 0.9,
  places: 1,
  solo: false,
});
const charity = (name: string) => core.db().insert(t.prospects).values({ name, kind: "charity", city: "Napa" });

describe("adding businesses", () => {
  test("fills in a charity's website instead of adding it twice", async () => {
    await charity("Bean Foundation");
    expect(await places.addPlaces([place("1", "Bean Foundation", "bean.example")], "Napa", "CA")).toMatchObject({
      added: 0,
      matched: 1,
    });
  });
  test("a website another lead already has does not stop the rest of the city", async () => {
    await places.addPlaces([place("1", "Bean Foundation", "bean.example")], "Vallejo", "CA");
    await charity("Bean Foundation");
    const second = [place("2", "Bean Foundation", "bean.example"), place("3", "Joe's Plumbing", "joes.example")];
    expect(await places.addPlaces(second, "Napa", "CA")).toMatchObject({ added: 1, matched: 0 });
    expect(await places.addPlaces(second, "Napa", "CA")).toMatchObject({ added: 0, matched: 0 });
  });
});

const event = (type: string, object: unknown) => ({ type, data: { object } }) as unknown as Stripe.Event;

describe("payments", () => {
  test("a paid subscription makes a client, once", async () => {
    stripeState.sub_1 = { id: "sub_1", status: "active" };
    const paid = event("customer.subscription.created", {
      id: "sub_1",
      metadata: { companyId: company, plan: "managed" },
    });
    await handle(paid);
    await handle(paid);
    expect((await core.db().select().from(t.companies))[0]).toMatchObject({
      status: "client",
      plan: "managed",
      subscriptionStatus: "active",
    });
    expect((await deal()).stage).toBe("won");
    // A paying client is no longer someone to chase.
    expect((await won()).outreach).toBe("replied");
    expect((await core.db().select().from(t.events)).filter((e) => e.kind === "paid")).toHaveLength(1);
    stripeState.sub_1 = { id: "sub_1", status: "canceled" };
    await handle(
      event("customer.subscription.deleted", { id: "sub_1", metadata: { companyId: company, plan: "managed" } }),
    );
    expect((await core.db().select().from(t.companies))[0]).toMatchObject({
      status: "past",
      subscriptionStatus: "canceled",
    });
  });
  test("a paid invoice settles its quote", async () => {
    await core.db().update(t.companies).set({ stripeCustomerId: "cus_1" });
    await core
      .db()
      .insert(t.quotes)
      .values({
        companyId: company,
        title: "Form",
        items: [{ label: "Form", cents: 45000 }],
        status: "accepted",
        stripeInvoiceId: "in_1",
      });
    stripeState.in_1 = { id: "in_1", customer: "cus_1", status: "paid", total: 45000, created: 1, number: "A-1" };
    await handle(event("invoice.paid", { id: "in_1" }));
    expect((await core.db().select().from(t.quotes))[0]!.status).toBe("paid");
    expect((await core.db().select().from(t.invoices))[0]).toMatchObject({
      cents: 45000,
      status: "paid",
      companyId: company,
    });
  });
  test("a forged webhook is refused", async () => {
    const forged = new Request("http://x/", {
      method: "POST",
      body: "{}",
      headers: { "stripe-signature": "t=1,v1=00" },
    });
    expect((await webhook(forged)).status).toBe(400);
  });
});

describe("advertising", () => {
  const terms = { budget: 50_000, feePercent: 20, feeMin: 7500 };
  const account = async () => (await ads.accountOf(company))!;
  const balance = async () => balanceOf(await core.db().select().from(t.adLedger));
  const tasks = async () => (await core.db().select().from(t.tasks)).map((one) => one.title);
  const signer = { name: "Dana Reyes", email: "dana@harbor.example", ip: "203.0.113.9", agent: "Test browser" };
  /** Stripe says an advertising invoice was paid. */
  const pays = async (id: string, cents = 60_000) => {
    const a = await account();
    stripeState[id] = {
      id,
      status: "paid",
      amount_paid: cents,
      total: cents,
      created: 1_790_000_000,
      customer: "cus_ads",
      parent: { subscription_details: { metadata: { kind: "ads", accountId: a.id, adFee: "10000" } } },
    };
    await handle(event("invoice.paid", { id }));
  };
  /** Everything up to the point where only the money is missing. */
  async function setUp() {
    await core.db().update(t.companies).set({ stripeCustomerId: "cus_ads" }).where(eq(t.companies.id, company));
    await ads.start({ id: company }, terms);
    await ads.agree(
      await account(),
      "Harbor Pantry",
      "Studio",
      {
        name: "Dana Reyes",
        email: "dana@harbor.example",
        ip: null,
        agent: null,
      },
      60_000,
    );
    await ads.saveBrief(
      await account(),
      { services: "Catering", area: "Benicia", phone: "707 555 0100", notes: "" },
      "Dana Reyes",
    );
    await ads.subscription((await account()).id, "sub_ads", "active");
    await ads.setExternal(await account(), "123-456-7890");
    await ads.setCard(await account(), "4242", 62_500);
    await ads.confirmCaps(await account());
  }

  test("steps are refused out of order", async () => {
    await ads.start({ id: company }, terms);
    // Nothing is agreed yet, so there is no account to make and nothing to say about what to advertise.
    await expect(ads.setExternal(await account(), "1234567890")).rejects.toThrow("agree to the advertising terms");
    await expect(
      ads.saveBrief(await account(), { services: "Catering", area: "Benicia", phone: "7075550100", notes: "" }, "Dana"),
    ).rejects.toThrow("agree to the advertising terms");
  });

  test("changing the terms asks for their agreement again, and is refused once the bank payment is set up", async () => {
    await ads.start({ id: company }, terms);
    await ads.agree(
      await account(),
      "Harbor Pantry",
      "Studio",
      {
        name: "Dana Reyes",
        email: "dana@harbor.example",
        ip: null,
        agent: null,
      },
      60_000,
    );
    expect((await account()).agreedText).toContain("$500 each month");
    await ads.start({ id: company }, { ...terms, budget: 80_000 });
    expect((await account()).agreedAt).toBeNull();
    await ads.subscription((await account()).id, "sub_ads", "active");
    await expect(ads.start({ id: company }, terms)).rejects.toThrow("already set up");
  });

  test("ads cannot be turned on until the money has arrived", async () => {
    await setUp();
    // They have been through the payment page, and every step of yours is done. The bank has not paid yet.
    await expect(ads.run(await account())).rejects.toThrow("first payment clears");
    await pays("in_1");
    await ads.run(await account());
    expect((await account()).status).toBe("active");
  });

  test("a payment is counted once, with the fee taken off beside it", async () => {
    await setUp();
    await pays("in_1");
    await pays("in_1");
    expect(await balance()).toBe(50_000);
    expect(await core.db().select().from(t.adLedger)).toHaveLength(2);
    expect((await account()).fundedAt).not.toBeNull();
  });

  test("an invoice for less than the full month is counted as what was really paid", async () => {
    await setUp();
    await pays("in_1", 30_000);
    expect(await balance()).toBe(20_000);
  });

  test("the website plan and the advertising never get mixed up", async () => {
    await setUp();
    stripeState.sub_ads = {
      id: "sub_ads",
      status: "active",
      metadata: { kind: "ads", accountId: (await account()).id },
    };
    await handle(
      event("customer.subscription.updated", { id: "sub_ads", metadata: { companyId: company, kind: "ads" } }),
    );
    // Paying for ads does not make them a website client or start a website plan.
    expect(await won()).toMatchObject({ subscriptionId: null, subscriptionStatus: null });
  });

  test("spending is replaced, not added, when a day is read again", async () => {
    await setUp();
    await pays("in_1");
    await ads.run(await account());
    const today = (await ads.adsOf(company))!.today;
    await ads.recordSpend(await account(), today, 1500);
    await ads.recordSpend(await account(), today, 1800);
    expect(await balance()).toBe(48_200);
  });

  test("the ads stop while two days of budget are still unpaid for, and say so out loud", async () => {
    await setUp();
    await pays("in_1");
    await ads.run(await account());
    const today = (await ads.adsOf(company))!.today;
    // $500 a month is $16.44 a day. $470 spent leaves $30, under two days' worth.
    await ads.recordSpend(await account(), today, 47_000);
    const a = await account();
    expect(a.status).toBe("paused");
    expect(a.alert).toContain("Pause the ads at Google Ads now");
    expect(await tasks()).toContainEqual(expect.stringContaining("Pause Harbor Pantry's ads at Google Ads now"));
    // And they cannot be switched back on with what is left.
    await expect(ads.run(await account())).rejects.toThrow("is left of what they paid");
  });

  test("a failed bank payment stops the ads the same day", async () => {
    await setUp();
    await pays("in_1");
    await ads.run(await account());
    stripeState.in_2 = {
      id: "in_2",
      status: "open",
      total: 60_000,
      created: 1_790_000_000,
      customer: "cus_ads",
      parent: { subscription_details: { metadata: { kind: "ads", accountId: (await account()).id } } },
    };
    await handle(event("invoice.payment_failed", { id: "in_2" }));
    expect(await account()).toMatchObject({
      status: "paused",
      pausedWhy: "A bank payment for the ads did not go through.",
    });
    await ads.subscription((await account()).id, "sub_ads", "past_due");
    await expect(ads.run(await account())).rejects.toThrow("did not go through");
  });

  test("money a bank takes back comes off the ledger once and stops the ads", async () => {
    await setUp();
    await pays("in_1");
    await ads.run(await account());
    await ads.reversed(await account(), 60_000, "dispute:dp_1", "Their bank took a payment for the ads back.");
    await ads.reversed(await account(), 60_000, "dispute:dp_1", "Their bank took a payment for the ads back.");
    expect(await balance()).toBe(-10_000);
    expect((await account()).status).toBe("paused");
  });

  test("ending returns what is unspent to them by way of a task", async () => {
    await setUp();
    await pays("in_1");
    await ads.end(await account());
    expect((await account()).status).toBe("ended");
    expect(await tasks()).toContainEqual(
      expect.stringContaining("Return $500.00 of unspent ad budget to Harbor Pantry"),
    );
    await expect(ads.run(await account())).rejects.toThrow("has ended");
  });

  test("terms changed after the brief must be agreed to again before any payment opens", async () => {
    await ads.start({ id: company }, terms);
    await ads.agree(await account(), "Harbor Pantry", "Studio", signer, 60_000);
    await ads.saveBrief(
      await account(),
      { services: "Catering", area: "Benicia", phone: "7075550100", notes: "" },
      "Dana",
    );
    await ads.start({ id: company }, { ...terms, budget: 100_000 });
    expect(stepProblem(ads.progressOf(await account()), "pay")).toContain("agree to the advertising terms");
  });

  test("agreeing to an amount that is no longer the amount is refused", async () => {
    await ads.start({ id: company }, terms);
    // Their page showed $600 a month. The budget went up before they pressed the button.
    await ads.start({ id: company }, { ...terms, budget: 100_000 });
    await expect(ads.agree(await account(), "Harbor Pantry", "Studio", signer, 60_000)).rejects.toThrow(
      "terms changed",
    );
    await ads.agree(await account(), "Harbor Pantry", "Studio", signer, 120_000);
    expect(await account()).toMatchObject({
      agreedName: "Dana Reyes",
      agreedHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  test("a payment that arrives after the advertising ended is all theirs, and you are told to refund it", async () => {
    await setUp();
    await pays("in_1");
    await ads.end(await account());
    await pays("in_2");
    // No fee is taken for a month with no ads: the whole $600 is on the ledger as theirs.
    expect(await balance()).toBe(110_000);
    expect(await tasks()).toContainEqual(expect.stringContaining("arrived after their advertising ended. Refund it"));
  });

  test("two part-refunds of one payment are counted as what was really refunded", async () => {
    await setUp();
    await pays("in_1");
    stripeState.invoice_payments = { data: [{ invoice: "in_1" }] };
    const refunded = (cents: number) =>
      handle(event("charge.refunded", { id: "ch_1", payment_intent: "pi_1", amount_refunded: cents }));
    await refunded(10_000);
    await refunded(10_000);
    // Stripe reports the running total: $100 so far, then $150 so far.
    await refunded(15_000);
    expect(await balance()).toBe(35_000);
  });

  test("a second payment page is refused when Stripe already holds a payment for these ads", async () => {
    await setUp();
    await ads.subscription((await account()).id, "sub_ads", "incomplete");
    stripeState.subscriptions = {
      data: [{ id: "sub_ads", status: "incomplete", metadata: { kind: "ads", accountId: (await account()).id } }],
    };
    await expect(adsCheckout(await won(), await account())).rejects.toThrow("already set up");
  });

  test("ads running with no spending entered for over a day get asked about, once", async () => {
    await setUp();
    await pays("in_1");
    await ads.run(await account());
    const long = Date.now() - 31 * 3_600_000;
    await core.db().update(t.adAccounts).set({ checkedAt: long });
    await ads.tick();
    await ads.tick();
    expect((await tasks()).filter((title) => title.startsWith("Enter what Harbor Pantry's ads cost"))).toHaveLength(1);
    expect((await ads.adsOf(company))!.stale).toBe(true);
  });

  test("a day that does not exist cannot hold spending", async () => {
    await setUp();
    await pays("in_1");
    await ads.run(await account());
    await expect(ads.recordSpend(await account(), "2026-02-31", 1000)).rejects.toThrow("already begun");
  });

  test("a card limit under the budget is refused, and only four digits are kept", async () => {
    await ads.start({ id: company }, terms);
    await ads.agree(
      await account(),
      "Harbor Pantry",
      "Studio",
      {
        name: "Dana Reyes",
        email: "dana@harbor.example",
        ip: null,
        agent: null,
      },
      60_000,
    );
    await ads.setExternal(await account(), "1234567890");
    await expect(ads.setCard(await account(), "4242", 40_000)).rejects.toThrow("suspends accounts");
    await expect(ads.setCard(await account(), "4242424242424242", 62_500)).rejects.toThrow("last four digits");
  });
});
