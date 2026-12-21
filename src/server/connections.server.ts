import Anthropic, { AuthenticationError } from "@anthropic-ai/sdk";
import { env } from "cloudflare:workers";
import { isNull } from "drizzle-orm";
import { Stripe } from "stripe";

import { companies } from "../db/schema.ts";
import { APP_URL, db, decrypt, encrypt, Problem, readSetting, writeSetting } from "./core.server.ts";

/** Keys for outside services. One saved in Settings wins over the same key in .env. */
const ENV = {
  claude: "ANTHROPIC_API_KEY",
  stripe: "STRIPE_SECRET_KEY",
  stripeHook: "STRIPE_WEBHOOK_SECRET",
  googleId: "GOOGLE_CLIENT_ID",
  googleSecret: "GOOGLE_CLIENT_SECRET",
  // Made by the deploy for the public address. Keys saved in Settings win over these.
  turnstileSite: "TURNSTILE_SITE_KEY",
  turnstileSecret: "TURNSTILE_SECRET_KEY",
} as const;
/** The photo libraries are only connected in Settings. */
type Library = "pexels" | "pixabay" | "openverse";
type Name = keyof typeof ENV | Library;

interface Saved {
  readonly sealed: string;
  readonly end: string;
}
type Store = Partial<Record<Name, Saved>> & {
  /** The webhook Studio made in Stripe, so it can be replaced or removed. */
  readonly stripeHookId?: string;
};

const store = async () => (await readSetting<Store>("connections")) ?? {};
const fromEnv = (name: Name) =>
  name in ENV ? String((env as unknown as Record<string, unknown>)[ENV[name as keyof typeof ENV]] ?? "") : "";
const seal = async (key: string): Promise<Saved> => ({ sealed: await encrypt(key), end: key.slice(-4) });

/**
 * A saved key, or nothing when it cannot be read. Keys are sealed with this copy of Studio's own key, so
 * one saved by another copy, or before that key changed, is as good as missing.
 */
const warned = new Set<Name>();
async function opened(name: Name): Promise<{ key: string; end: string } | undefined> {
  const saved = (await store())[name];
  if (!saved) return undefined;
  try {
    return { key: await decrypt(saved.sealed), end: saved.end };
  } catch {
    // Said once, not on every request.
    if (!warned.has(name)) {
      warned.add(name);
      console.error(`The saved ${name} key cannot be read, so it is ignored. Enter it again in Settings.`);
    }
    return undefined;
  }
}

/** The key itself, or an empty text. Only for calling the service: never log it or send it to the browser. */
export async function credential(name: Name): Promise<string> {
  return (await opened(name))?.key ?? fromEnv(name);
}
export const has = async (name: Name) => (await credential(name)) !== "";

/** What Settings may show: whether a key is there, where it came from, and its last four characters. */
export async function shown(name: Name) {
  const saved = await opened(name);
  if (saved) return { end: saved.end, saved: true };
  const key = fromEnv(name);
  return key ? { end: key.slice(-4), saved: false } : null;
}

export const isLive = (key: string) => /^(sk|rk)_live_/.test(key);
const stripeFor = (key: string) => new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });

export async function connectClaude(key: string): Promise<void> {
  if (!key.startsWith("sk-ant-")) throw new Problem("A Claude API key starts with sk-ant-.");
  try {
    await new Anthropic({ apiKey: key, maxRetries: 1 }).models.list({ limit: 1 });
  } catch (error) {
    if (error instanceof AuthenticationError)
      throw new Problem("Claude did not accept this key. Copy it again, or make a new one.");
    console.error("claude key check", error instanceof Error ? error.name : "failed");
    throw new Problem("Claude could not be reached to check the key. Try again in a minute.");
  }
  await writeSetting("connections", { ...(await store()), claude: await seal(key) });
}

/** `accepts` is passed in because the photo search itself reads its key from here. */
export async function connectLibrary(
  library: "pexels" | "pixabay",
  key: string,
  accepts: (key: string) => Promise<boolean | undefined>,
): Promise<void> {
  const name = library === "pexels" ? "Pexels" : "Pixabay";
  const ok = await accepts(key);
  if (ok === false) throw new Problem(`${name} did not accept this key. Copy it again from your ${name} account.`);
  if (ok === undefined) throw new Problem(`${name} could not be reached to check the key. Try again in a minute.`);
  await writeSetting("connections", { ...(await store()), [library]: await seal(key) });
}

/**
 * Asks Openverse for a free key. Openverse then emails a link, and the key only gets its full allowance once that is
 * clicked. Its two halves are kept together, as "id:secret".
 */
export async function connectOpenverse(email: string): Promise<void> {
  const response = await fetch("https://api.openverse.org/v1/auth_tokens/register/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      // The name has to be unlike every other one registered there.
      name: `Studio ${crypto.randomUUID().slice(0, 8)}`,
      description: "Finds freely licensed photos for draft websites made for local businesses and charities.",
      email,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
  if (!response) throw new Problem("Openverse could not be reached. Try again in a minute.");
  const out = (await response.json().catch(() => null)) as { client_id?: string; client_secret?: string } | null;
  if (!response.ok || !out?.client_id || !out.client_secret)
    throw new Problem(
      response.status === 429
        ? "Openverse is not taking requests from here right now. Try again in an hour."
        : "Openverse did not give out a key. Check the email address and try again.",
    );
  await writeSetting("connections", {
    ...(await store()),
    openverse: await seal(`${out.client_id}:${out.client_secret}`),
  });
}

const EVENTS = [
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.finalized",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.voided",
] as const;

/** Saves the key and sets up payment updates. `hook` is needed only when Stripe will not let us make one. */
export async function connectStripe(given: string, hook: string): Promise<{ note: string }> {
  // With no key given, the signing secret is added to the key already here. That is how payment updates
  // are set up on a developer's machine, where Stripe's own tool forwards them and prints the secret.
  const key = given || (hook ? await credential("stripe") : "");
  if (!key) throw new Problem("Paste your Stripe key.");
  if (!/^(sk|rk)_(test|live)_/.test(key))
    throw new Problem("Use a secret or restricted key. It starts with sk_ or rk_, not pk_.");
  if (hook && !hook.startsWith("whsec_")) throw new Problem("The webhook signing secret starts with whsec_.");
  const stripe = stripeFor(key);
  try {
    await stripe.customers.list({ limit: 1 });
  } catch (error) {
    if (error instanceof Stripe.errors.StripeAuthenticationError)
      throw new Problem("Stripe did not accept this key. Copy it again, or make a new one.");
    if (error instanceof Stripe.errors.StripePermissionError)
      throw new Problem("This key cannot read customers. Give it write access to Customers, Checkout, and Billing.");
    throw new Problem("Stripe could not be reached to check the key. Try again in a minute.");
  }
  const before = await store();
  const old = await credential("stripe");
  // Test and live customers are separate in Stripe, so an id from one means nothing in the other.
  if (old && isLive(old) !== isLive(key))
    await db().update(companies).set({ stripeCustomerId: null }).where(isNull(companies.subscriptionId));

  let secret = hook;
  let hookId: string | undefined;
  let note = "";
  if (!secret && APP_URL().startsWith("https:")) {
    try {
      await dropHook(before);
      const made = await stripe.webhookEndpoints.create({
        url: `${APP_URL()}/api/stripe/webhook`,
        enabled_events: [...EVENTS],
        description: "Studio",
      });
      secret = made.secret ?? "";
      hookId = made.id;
    } catch {
      note = "Stripe would not let Studio set up payment updates. Add the signing secret by hand.";
    }
  } else if (!secret) note = "Payment updates start once Studio is on its own web address.";

  const { stripeHook: _hook, stripeHookId: _id, ...rest } = before;
  await writeSetting("connections", {
    ...rest,
    stripe: await seal(key),
    ...(secret ? { stripeHook: await seal(secret) } : {}),
    ...(hookId ? { stripeHookId: hookId } : {}),
  } satisfies Store);
  return { note };
}

async function dropHook(saved: Store) {
  if (!saved.stripeHookId || !saved.stripe) return;
  const key = await credential("stripe");
  if (key)
    await stripeFor(key)
      .webhookEndpoints.del(saved.stripeHookId)
      .catch(() => undefined);
}

export async function connectGoogle(id: string, secret: string): Promise<void> {
  if (!id.endsWith(".apps.googleusercontent.com"))
    throw new Problem("The client ID ends with .apps.googleusercontent.com.");
  await writeSetting("connections", {
    ...(await store()),
    googleId: await seal(id),
    googleSecret: await seal(secret),
  });
}

/** Saves the two keys of a Turnstile widget, after Cloudflare confirms the secret is a real one. */
export async function connectTurnstile(site: string, secret: string): Promise<void> {
  if (!/^(0x|[123]x)[\w-]{10,}$/.test(site)) throw new Problem("A Turnstile site key starts with 0x.");
  const asked = new FormData();
  asked.set("secret", secret);
  asked.set("response", "check");
  let codes: string[];
  try {
    const answer = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: asked,
      signal: AbortSignal.timeout(8000),
    });
    codes = ((await answer.json()) as { "error-codes"?: string[] })["error-codes"] ?? [];
  } catch {
    throw new Problem("Cloudflare could not be reached to check the key. Try again in a minute.");
  }
  if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret"))
    throw new Problem("Cloudflare did not accept this secret key. Copy it again.");
  await writeSetting("connections", {
    ...(await store()),
    turnstileSite: await seal(site),
    turnstileSecret: await seal(secret),
  });
}

/** Forgets the keys saved here. A key in .env stays, because only the owner can remove that. */
export async function forget(service: "claude" | "stripe" | "google" | "turnstile" | Library): Promise<void> {
  const saved = await store();
  if (service === "stripe") await dropHook(saved);
  const gone = {
    claude: ["claude"],
    pexels: ["pexels"],
    pixabay: ["pixabay"],
    openverse: ["openverse"],
    stripe: ["stripe", "stripeHook", "stripeHookId"],
    google: ["googleId", "googleSecret"],
    turnstile: ["turnstileSite", "turnstileSecret"],
  };
  await writeSetting(
    "connections",
    Object.fromEntries(Object.entries(saved).filter(([name]) => !gone[service].includes(name))),
  );
}
