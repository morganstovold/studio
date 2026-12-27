import { type Page, pageText } from "./audit.ts";

/** What else a front page gives away about the people behind it. Plain rules only, like the rest of the grading. */
export interface Signals {
  /** The newest thing that shows somebody is still running the place. */
  readonly life?: string;
  /** The newest year on the page, when that is not recent. */
  readonly lastYear?: number;
  /** Tools on the site that only make sense for someone who pays to be found. */
  readonly spends?: readonly string[];
  /** The company credited with the website. */
  readonly madeBy?: string;
  /** The year their web address was registered. */
  readonly since?: number;
  /** The service their website runs on, when the code gives it away. */
  readonly platform?: string;
  /** Words that show a head office runs this website, not the people at this address. */
  readonly network?: string;
  /** How many customer reviews their own website counts. */
  readonly reviews?: number;
  /** A California contractor's licence number on the page, and about when a number that high was issued. */
  readonly licence?: { readonly number: string; readonly about?: number };
  /** The year the business says it started, from the details a site gives search engines. */
  readonly founded?: number;
}

/**
 * California hands out contractor licence numbers in order, so a number says roughly when its holder was first
 * licensed. These are round figures from published licence records; good to within a few years, which is all an
 * "about how long" needs.
 */
const LICENSED: readonly (readonly [number, number])[] = [
  [300_000, 1974],
  [400_000, 1981],
  [500_000, 1986],
  [600_000, 1990],
  [700_000, 1995],
  [800_000, 2001],
  [900_000, 2007],
  [1_000_000, 2015],
  [1_050_000, 2019],
  [1_100_000, 2023],
];
export function licensedAbout(number: number): number | undefined {
  if (number < LICENSED[0]![0] || number > 1_200_000) return undefined;
  for (let at = 1; at < LICENSED.length; at++) {
    const [low, from] = LICENSED[at - 1]!;
    const [high, to] = LICENSED[at]!;
    if (number <= high) return Math.round(from + ((number - low) / (high - low)) * (to - from));
  }
  return LICENSED.at(-1)![1];
}

function reviewsIn(html: string, text: string): number | undefined {
  const counts = [
    ...[...html.matchAll(/"(?:reviewCount|ratingCount)"\s*:\s*"?(\d{1,6})/g)].map((m) => Number(m[1])),
    ...[
      ...text.matchAll(
        /\b(\d{1,3}(?:,\d{3})|\d{2,5})\+?\s+(?:verified |customer |google |yelp |five[- ]star |5[- ]star )*reviews\b/gi,
      ),
    ].map((m) => Number(m[1]!.replace(/,/g, ""))),
  ].filter((n) => n >= 5 && n <= 50_000);
  return counts.length ? Math.max(...counts) : undefined;
}

/**
 * Services a small organization builds its own website with, the sign each leaves in the code, and the price
 * of its cheapest paid plan in US dollars a month, billed yearly. Looked up in December 2026 on review sites,
 * so treat each as "about". Without a price, what they pay depends on who hosts it for them.
 */
export const PLATFORMS: readonly { name: string; sign: RegExp; from?: number }[] = [
  { name: "Wix", sign: /static\.wixstatic\.com|wix\.com website builder|parastorage\.com/i, from: 17 },
  { name: "Squarespace", sign: /static1\.squarespace\.com|squarespace-cdn\.com|<!-- this is squarespace/i, from: 16 },
  { name: "GoDaddy", sign: /img1\.wsimg\.com|go ?daddy website builder/i, from: 10 },
  { name: "Weebly", sign: /editmysite\.com|cdn\d*\.weebly\.com/i, from: 10 },
  { name: "Shopify", sign: /cdn\.shopify\.com/i, from: 29 },
  { name: "Webflow", sign: /website-files\.com|data-wf-site=/i, from: 15 },
  { name: "WordPress.com", sign: /\bs[0-2]\.wp\.com|\.files\.wordpress\.com/i, from: 4 },
  { name: "Google Sites", sign: /sites\.google\.com\/|content=["']Google Sites/i, from: 0 },
  { name: "Homestead", sign: /homestead\.com|\/~site\/siteapps|\/~media\/elements/i },
  { name: "Duda", sign: /cdn-website\.com|multiscreensite\.com|dudaone/i },
  { name: "WordPress", sign: /\/wp-content\/|\/wp-includes\/|content=["']WordPress/i },
];

/** What a lead likely pays for its website today, in words. */
export function hostingNow(platform: string | undefined): string | undefined {
  const found = PLATFORMS.find((p) => p.name === platform);
  if (!found) return undefined;
  if (found.from === undefined) return `${found.name}. What they pay depends on who hosts it.`;
  if (found.from === 0) return `${found.name}, which is free`;
  return `${found.name}, from about $${found.from} a month ($${found.from * 12} a year)`;
}

const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december";
const monthOf = (name: string) => MONTHS.split("|").findIndex((m) => m.startsWith(name.toLowerCase().slice(0, 3)));
const YEAR = 365 * 86_400_000;

/** The newest date on the page that is close to today. Dates far off are history or long-range plans. */
function recentDate(html: string, text: string, now: Date): Date | undefined {
  const dates: Date[] = [];
  const add = (year: number, month: number, day = 1) => dates.push(new Date(year, month, day));
  const month = `(${MONTHS}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)`;
  for (const [, m, d, y] of text.matchAll(
    new RegExp(`\\b${month}\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d\\d)\\b`, "gi"),
  ))
    add(Number(y), monthOf(m!), Number(d));
  for (const [, m, y] of text.matchAll(new RegExp(`\\b${month}\\.?,? (20\\d\\d)\\b`, "gi")))
    add(Number(y), monthOf(m!));
  for (const [, m, d, y] of text.matchAll(/\b(1[0-2]|0?[1-9])\/(3[01]|[12]\d|0?[1-9])\/(20\d\d)\b/g))
    add(Number(y), Number(m) - 1, Number(d));
  for (const [, y, m, d] of html.matchAll(
    /(?:modified_time|updated_time|published_time|datetime|datePublished|dateModified|startDate)["']?\s*(?:content)?\s*[:=]\s*["'](20\d\d)-(\d\d)-(\d\d)/gi,
  ))
    add(Number(y), Number(m) - 1, Number(d));
  return dates
    .filter((d) => Math.abs(d.getTime() - now.getTime()) <= YEAR)
    .toSorted((a, b) => b.getTime() - a.getTime())[0];
}

const SPENDS: readonly [RegExp, string][] = [
  [/\bAW-\d{8,}|googleadservices\.com|google_conversion_id/i, "Google Ads"],
  [/connect\.facebook\.net\/[^"']*fbevents\.js|\bfbq\s*\(/i, "Facebook ads"],
  [/bat\.bing\.com/i, "Microsoft Ads"],
  [/callrail\.com|calltrk\.com|calltrackingmetrics/i, "call tracking"],
];

/** A chain or franchise decides its website centrally, so the local branch cannot say yes. */
const NETWORK: readonly [RegExp, string][] = [
  [/\b(own|buy|open) a franchise\b|\bfranchis(e|ing) (opportunit|information|inquir)/i, "Offers franchises"],
  [
    /\bfind (a|your|the nearest) (location|store|shop|branch|office|local \w+)\b|\bstore locator\b/i,
    "Has a location finder",
  ],
  [/\bindependently owned and operated\b/i, "Says each branch is independently owned"],
  [
    /\b(\d{2,}|hundreds of|thousands of) locations\b|\blocations (nationwide|across the (country|u\.?s))/i,
    "Lists many locations",
  ],
];

const BUILDERS =
  /^(wix|squarespace|godaddy|wordpress|weebly|shopify|google|duda|webflow|joomla|drupal|you|us|the|our|a|an)\b/i;
const CREDIT =
  /(?<!\b(?:icons?|logos?|photos?|images?|theme|template) )(?:web ?site|site|web ?design(?:ed)?|web ?development|designed|developed)(?:(?:,| and| &| design(?:ed)?| developed| created| built| hosted| maintained| hosting)+)? by:?\s*/i;

function madeBy(html: string): string | undefined {
  const end = html
    .slice(-60_000)
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ")
    .slice(-30_000);
  const linked = new RegExp(`${CREDIT.source}(?:<(?!a\\b)[^>]+>\\s*)*<a\\b[^>]*>([\\s\\S]{2,200}?)</a>`, "i").exec(
    end,
  )?.[1];
  const plain = new RegExp(`${CREDIT.source}([A-Z][\\w&.' -]{2,40})`).exec(pageText(end))?.[1];
  const name = (linked ? pageText(linked) : plain)
    ?.split(/ [-–|©]|\. /)[0]
    ?.replace(/^(web ?)?(site )?design(ed)? by /i, "")
    .trim();
  return name &&
    name.length >= 3 &&
    name.length <= 50 &&
    !BUILDERS.test(name) &&
    !/theme|dave gandy|font awesome|bootstrap/i.test(name)
    ? name
    : undefined;
}

export function signalsOf(page: Page, now = new Date()): Signals {
  const { html } = page;
  const text = pageText(html);
  const recent = recentDate(html, text, now);
  const hiring = /\b(now hiring|we(?:'|’)?re hiring|we are hiring|join our team|open positions)\b/i.test(text);
  const thisYear = now.getFullYear();
  const years = [...text.matchAll(/(?:(?<![\d$.,/-])|(?<=\b\d{1,2}\/\d{1,2}\/))(?:19|20)\d\d(?![\d,.]?\d)/g)].map(
    ([y]) => Number(y),
  );
  const latest = Math.max(0, ...years.filter((y) => y >= 1995 && y <= thisYear + 1));
  const life = recent
    ? `Mentions ${recent.toLocaleDateString("en-US", { month: "long", year: "numeric" })}`
    : hiring
      ? "Says they are hiring"
      : latest >= thisYear - 1
        ? `Mentions ${latest}`
        : undefined;
  const spends = SPENDS.filter(([pattern]) => pattern.test(html)).map(([, name]) => name);
  const by = madeBy(html);
  const platform = PLATFORMS.find((p) => p.sign.test(html))?.name;
  const network = NETWORK.find(([pattern]) => pattern.test(text))?.[1];
  const reviews = reviewsIn(html, text);
  const licence = /\b(?:lic(?:ense)?\.?\s*(?:#|no\.?|number)|CSLB)\s*:?\s*#?\s*(\d{6,7})\b/i.exec(text)?.[1];
  const about = licence ? licensedAbout(Number(licence)) : undefined;
  const founded = Number(/"foundingDate"\s*:\s*"((?:18|19|20)\d\d)/.exec(html)?.[1]);
  return {
    ...(reviews ? { reviews } : {}),
    ...(licence ? { licence: { number: licence, ...(about ? { about } : {}) } } : {}),
    ...(founded >= 1850 && founded <= thisYear ? { founded } : {}),
    ...(network ? { network } : {}),
    ...(life ? { life } : latest ? { lastYear: latest } : {}),
    ...(spends.length ? { spends } : {}),
    ...(by ? { madeBy: by } : {}),
    ...(platform ? { platform } : {}),
  };
}

/** Where the public record of a web address is kept. Only the kinds nearly every business here uses. */
export function registryUrl(host: string | null): string | undefined {
  const [name, kind] = host?.toLowerCase().split(".").slice(-2) ?? [];
  if (!name || !kind || !/^[a-z0-9-]+$/.test(name)) return undefined;
  if (kind === "com" || kind === "net") return `https://rdap.verisign.com/${kind}/v1/domain/${name}.${kind}`;
  if (kind === "org") return `https://rdap.publicinterestregistry.org/rdap/domain/${name}.org`;
  return undefined;
}

export function registeredIn(record: unknown): number | undefined {
  const events = (record as { events?: { eventAction?: string; eventDate?: string }[] } | null)?.events;
  const date = Array.isArray(events) ? events.find((e) => e.eventAction === "registration")?.eventDate : undefined;
  const year = date ? new Date(date).getFullYear() : Number.NaN;
  return year >= 1985 ? year : undefined;
}
