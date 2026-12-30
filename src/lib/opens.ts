/**
 * Whether a request for a link sent to a company looks like a person opening it, and on what.
 *
 * A link in a message is fetched by more than the reader: the phone that draws its little preview card, the mail
 * service that scans it, a search crawler. Those say what they are, and are not counted. A scanner that calls itself
 * an ordinary browser cannot be told from a person, so a count is "about this many", never proof.
 */
const NOT_A_PERSON =
  /bot|crawl|spider|slurp|preview|scan|fetch|monitor|facebookexternalhit|facebot|whatsapp|telegram|discord|slack|skype|embedly|curl|wget|python|okhttp|java\/|go-http|headless|lighthouse|pingdom|uptime|proofpoint|mimecast|barracuda|safelinks|google-safety|googleimageproxy|yahoomailproxy/i;

export function byAPerson(method: string, headers: Headers): boolean {
  if (method !== "GET") return false;
  const agent = headers.get("user-agent") ?? "";
  if (!agent || NOT_A_PERSON.test(agent)) return false;
  // A browser loading a page ahead of a click it expects.
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""}`;
  return !/prefetch|prerender|preview/i.test(purpose);
}

/**
 * The mark left in a browser that has been signed in to Studio. The links sent to companies are on addresses with
 * no sign-in, so this is how a look from your own browser is told from theirs and left uncounted.
 */
export const STUDIO_BROWSER = "studio_browser";
export const fromStudioBrowser = (headers: Headers) =>
  new RegExp(`(?:^|;\\s*)${STUDIO_BROWSER}=1(?:;|$)`).test(headers.get("cookie") ?? "");

/** What they opened it on, in a word or two, for the timeline. */
export function deviceOf(agent: string): string {
  if (/iPhone/.test(agent)) return "On an iPhone";
  if (/iPad/.test(agent)) return "On an iPad";
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? "On an Android phone" : "On an Android tablet";
  if (/Macintosh|Mac OS X/.test(agent)) return "On a Mac";
  if (/Windows/.test(agent)) return "On a Windows computer";
  if (/CrOS/.test(agent)) return "On a Chromebook";
  if (/Linux/.test(agent)) return "On a Linux computer";
  return "On an unknown device";
}

/** The timeline kinds: the link to the preview of their site, and their own page. */
export const OPENED = { preview: "opened_preview", page: "opened_page" } as const;
/** Opens this close together are one look: a reload, a second tab, the same person coming back from lunch. */
export const ONE_LOOK = 30 * 60_000;

/** The times a company opened something, newest first, as one line for a screen. Null when they never have. */
export function opensLine(times: readonly number[], ago: (time: number) => string): string | null {
  if (times.length === 0) return null;
  const last = ago(Math.max(...times));
  return times.length === 1 ? `Opened once, ${last}` : `Opened ${times.length} times, last ${last}`;
}
