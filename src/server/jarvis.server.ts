/**
 * Tells Jarvis, Morgan's own assistant, that something happened in Studio, so it can say so without being asked.
 *
 * One small note each time: a title, a line of detail and whether it needs Morgan now. The detail is Studio's own
 * words with names in them; what somebody outside wrote (an enquiry's words, an email's body) is never sent this
 * way, and Jarvis reads it through /mcp when it wants it. Nothing here calls an AI: it is a note to one address.
 *
 * Off unless both JARVIS_URL and EVENTS_KEY are set. It never throws and never waits long, so a Jarvis that is
 * down cannot hold up an enquiry, the mail check or a deploy note.
 */
import { env } from "cloudflare:workers";

export interface Happening {
  readonly title: string;
  readonly detail: string;
  /** Only what needs Morgan now: a new enquiry, or a client's own domain failing to deploy. */
  readonly urgent: boolean;
}

const WAIT = 5000;

export async function tellJarvis(event: Happening): Promise<boolean> {
  const { JARVIS_URL: base, EVENTS_KEY: key } = env as { JARVIS_URL?: string; EVENTS_KEY?: string };
  if (!base || !key) return false;
  try {
    const url = new URL(`${base.replace(/\/+$/, "")}/events`);
    if (url.protocol !== "https:" && url.hostname !== "localhost") return false;
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        kind: "studio",
        title: event.title.slice(0, 200),
        detail: event.detail.slice(0, 1000),
        urgent: event.urgent,
      }),
      signal: AbortSignal.timeout(WAIT),
    });
    if (!res.ok) console.error("jarvis event", res.status);
    return res.ok;
  } catch (error) {
    console.error("jarvis event", error instanceof Error ? error.name : "failed");
    return false;
  }
}
