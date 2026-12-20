/**
 * Who is using the admin. Sign-in itself is Cloudflare Access's job: it sits in front of the admin and
 * the content API, asks for an emailed code, and puts a signed token on every request it lets through.
 * This file only checks that token. There are no passwords or sessions to look after here.
 */

/** Who Cloudflare Access says is asking. Their place in the admin (`User`) is the store's to say. */
export interface Identity {
  readonly email: string;
}

export type AuthMode =
  /** A developer's own machine: everyone is this person. Never set on a deployed site. */
  | { readonly kind: "dev"; readonly email: string }
  /** Cloudflare Access. `team` is the Zero Trust team's address, `audience` the application's tag. */
  | { readonly kind: "access"; readonly team: string; readonly audience: string }
  /** No admin on this deployment (a pull request's preview): every request is refused. */
  | { readonly kind: "off" };

interface Jwk {
  readonly kid: string;
  readonly kty: string;
  readonly n: string;
  readonly e: string;
  readonly alg?: string;
}

const KEYS_FOR_MS = 60 * 60 * 1000;
const keyCache = new Map<string, { readonly at: number; readonly keys: Map<string, CryptoKey> }>();

async function signingKeys(team: string, fresh: boolean): Promise<Map<string, CryptoKey>> {
  const cached = keyCache.get(team);
  if (cached && !fresh && Date.now() - cached.at < KEYS_FOR_MS) return cached.keys;
  const response = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error(`Cloudflare Access keys could not be read (${response.status}).`);
  const body = (await response.json()) as { keys: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys) {
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]),
    );
  }
  keyCache.set(team, { at: Date.now(), keys });
  return keys;
}

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));

const decodeJson = (part: string): unknown => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));

function tokenOf(request: Request): string | undefined {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header) return header;
  const cookie = request.headers.get("cookie") ?? "";
  return /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie)?.[1];
}

/** The signed-in person, or nothing when the request carries no valid token. */
export async function authenticate(request: Request, mode: AuthMode): Promise<Identity | undefined> {
  if (mode.kind === "dev") return { email: mode.email };
  if (mode.kind === "off") return undefined;
  const token = tokenOf(request);
  if (!token) return undefined;
  try {
    const [head, body, signature] = token.split(".");
    if (!head || !body || !signature) return undefined;
    const header = decodeJson(head) as { kid?: string; alg?: string };
    if (header.alg !== "RS256" || !header.kid) return undefined;
    // A key we haven't seen may be a rotation: read the list again once before refusing.
    const key =
      (await signingKeys(mode.team, false)).get(header.kid) ?? (await signingKeys(mode.team, true)).get(header.kid);
    if (!key) return undefined;
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      fromBase64Url(signature),
      new TextEncoder().encode(`${head}.${body}`),
    );
    if (!valid) return undefined;
    const claims = decodeJson(body) as { aud?: string | string[]; exp?: number; iss?: string; email?: string };
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(mode.audience)) return undefined;
    if (claims.iss !== `https://${mode.team}`) return undefined;
    if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) return undefined;
    return typeof claims.email === "string" && claims.email !== "" ? { email: claims.email.toLowerCase() } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the sign-in setting a deployment was given: `dev:someone@example.com`, `access:<team>:<audience>`
 * or `off`. Anything unreadable is `off`, so a mistake closes the admin instead of opening it.
 */
export function authModeFrom(setting: string | undefined): AuthMode {
  const [kind, first, second] = (setting ?? "").split(":");
  if (kind === "dev" && first) return { kind: "dev", email: first };
  if (kind === "access" && first && second) return { kind: "access", team: first, audience: second };
  return { kind: "off" };
}
