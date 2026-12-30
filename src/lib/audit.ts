import { photoCandidates, type Pictures, picturesOf } from "./photos.ts";
import type { Signals } from "./signals.ts";

/** Checks a website the way a visitor meets it. Plain rules only: no AI, no cost, same answer every time. */

export interface AuditCheck {
  readonly key: string;
  readonly label: string;
  readonly ok: boolean;
  readonly note: string;
}

export type Size = "tiny" | "small" | "established" | "large";

export interface AuditResult {
  readonly at: number;
  readonly url: string;
  readonly loads: boolean;
  /** A domain for sale or an empty "coming soon" page. */
  readonly parked?: boolean;
  readonly checks: readonly AuditCheck[];
  /** 0 (does its job) to 35 (no working site). */
  readonly gap: number;
  /** 0 (recent) to 10 (from another era), with what gave it away. */
  readonly dated?: { readonly points: number; readonly signs: readonly string[] };
  /** Why this page may belong to someone else. The lists these leads come from sometimes pair a name with the wrong address. */
  readonly doubt?: string;
  readonly size?: { readonly is: Size; readonly signs: readonly string[] };
  readonly signals?: Signals;
  /** How many large photos the front page has, as far as could be told. */
  readonly photos?: Pictures;
}

export const MAX_GAP = 35;

/** How much each failing check adds to the gap. Together they stay below a site that does not load at all. */
const WEIGHT: Record<string, number> = {
  secure: 5,
  mobile: 7,
  speed: 4,
  title: 2,
  description: 2,
  donate: 5,
  volunteer: 3,
  contact: 4,
  fresh: 3,
};

export interface Page {
  readonly url: string;
  readonly status: number;
  readonly ms: number;
  readonly html: string;
}

const strip = (html: string) =>
  html
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    // Invisible spacers that site builders scatter through text.
    .replace(/&#8203;|&#65279;|[\u200b\ufeff]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&rsquo;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

export const pageText = strip;

const ROW = "\u241e";

/**
 * The words of a page for someone who has to understand it, where pageText is for searching it. A table keeps
 * its shape: one line a row, cells apart, and an empty cell still counted, so a class time stays under its day.
 */
export function readingText(html: string): string {
  // Innermost rows only: site builders nest whole pages inside layout tables.
  const kept = html.replace(/<tr\b[^>]*>((?:(?!<tr\b|<table\b)[\s\S])*?)<\/tr>/gi, (whole, row: string) => {
    const cells = [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)(?=<t[dh]\b|$)/gi)].map(([, cell]) => strip(cell!) || "-");
    return cells.length < 3 ? whole : ` ${ROW} ${cells.join(" | ")} ${ROW} `;
  });
  return strip(kept)
    .replace(new RegExp(`\\s*${ROW}(?:\\s*${ROW})*\\s*`, "g"), "\n")
    .trim();
}

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

/**
 * Many footers have the year written by a line of script, so it never falls behind. Read without the script, such a
 * footer says nothing, or says only the year the firm began: “© 2000 - ” followed by a script.
 */
const yearWritten = (html: string, now: Date) =>
  html.replace(
    /<script\b[^>]*>(?:(?!<\/script>)[\s\S]){0,300}?getFullYear\(\)[\s\S]{0,300}?<\/script>/gi,
    ` ${now.getFullYear()} `,
  );

function copyrightYear(text: string): number | undefined {
  const years = [
    ...text.matchAll(/(?:©|&copy;|copyright|\(c\))\D{0,20}(?:(?:19|20)\d\d\s*[-–]\s*)?(20\d\d|19\d\d)/gi),
  ].map((m) => Number(m[1]));
  return years.length ? Math.max(...years) : undefined;
}

/** What in the code gives away when a site was built. Each sign is something we can point at. */
export function datedness(html: string, now = new Date()): { points: number; signs: string[] } {
  const signs: [number, string][] = [];
  const add = (points: number, sign: string) => signs.push([points, sign]);
  const generator = /<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i.exec(html)?.[1] ?? "";
  // A page with a phone layout was built or rebuilt in the last decade. Old tags on one are leftovers, from a form
  // or a site builder, and say little about how the page looks.
  const phones = /<meta[^>]+name=["']?viewport/i.test(html);

  if (
    /FrontPage|Dreamweaver|GoLive|Homestead|iWeb|Microsoft Word|NetObjects|Publisher|CoffeeCup|WYSIWYG Web Builder/i.test(
      generator,
    )
  )
    add(5, `Made with ${generator.split(/[;,(]/)[0]!.trim().slice(0, 40)}, a tool from the 2000s`);
  const wordpress = /WordPress (\d+)\.(\d+)/i.exec(generator);
  if (wordpress && Number(wordpress[1]) < 6)
    add(Number(wordpress[1]) < 5 ? 3 : 1, `Runs WordPress ${wordpress[1]}.${wordpress[2]}, which is years out of date`);
  const joomla = /Joomla! (1|2|3)\b/i.exec(generator);
  if (joomla) add(3, `Runs Joomla ${joomla[1]}, which is no longer supported`);

  if (/\.swf\b|application\/x-shockwave-flash/i.test(html)) add(5, "Uses Flash, which no browser can show");
  if (/<frameset\b/i.test(html)) add(5, "Built with frames");
  if (/<(marquee|blink)\b/i.test(html)) add(4, "Has scrolling or blinking text");
  if (count(html, /<font\b/gi) >= 3 || count(html, /<center\b/gi) >= 3)
    add(phones ? 1 : 3, "Styled with tags dropped from the web long ago");
  const nested = count(html, /<table\b/gi);
  if (nested >= 4 && /<t[dr][^>]+(?:bgcolor|width|background|valign)=/i.test(html))
    add(phones ? 1 : 4, phones ? "Still uses tables for parts of its layout" : "Laid out with tables");
  if (/spacer\.gif|pixel\.gif|clear\.gif/i.test(html)) add(2, "Uses invisible spacer images");
  if (!phones) add(4, "No phone layout, so it likely predates smartphones");
  if (/<!DOCTYPE[^>]+(HTML 4|XHTML 1)/i.test(html)) add(2, "Written to a standard from around 2000");
  if (/jquery[.-]?(?:min[.-])?1\.\d+|\/jquery\/1\.\d/i.test(html)) add(1, "Uses code from around 2012");
  if (/bootstrap[^"']*[/@-](2|3)\.\d/i.test(html)) add(1, "Uses an old version of its design kit");
  if (/google-analytics\.com\/(ga|urchin)\.js|["']UA-\d{4,}-\d+["']/.test(html) && !/G-[A-Z0-9]{8,}/.test(html))
    // True of many sites that are otherwise looked after, so by itself it does not make a site look its age.
    add(1, "Its visitor counter stopped working in 2023");
  if (/plus\.google\.com/i.test(html)) add(2, "Links to Google+, which closed in 2019");
  if (/best viewed (?:in|with)|you are visitor (?:number|#)|hit counter/i.test(html))
    add(4, "Has a visitor counter or a “best viewed in” note");
  const year = copyrightYear(strip(yearWritten(html, now)));
  const behind = year === undefined ? 0 : now.getFullYear() - year;
  if (behind >= 2) add(behind >= 8 ? 4 : behind >= 5 ? 3 : 1, `The footer still says ${year}`);

  signs.sort((a, b) => b[0] - a[0]);
  return {
    points: Math.min(
      10,
      signs.reduce((sum, [p]) => sum + p, 0),
    ),
    signs: signs.map(([, sign]) => sign),
  };
}

export interface Known {
  readonly name?: string;
  readonly city?: string | null;
  readonly state?: string | null;
  /** Work that is most often one person. */
  readonly solo?: boolean;
  readonly places?: number;
  readonly category?: string | null;
}

/** Reads how big an organization is from what its own front page says. */
export function sizeOf(html: string, known: Known = {}, now = new Date()): { is: Size; signs: string[] } {
  const text = strip(html);
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#?]*)[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({
    to: m[1]!.toLowerCase(),
    says: strip(m[2] ?? ""),
  }));
  const linksTo = (pattern: RegExp) => links.some((l) => l.says.length < 60 && pattern.test(l.says));
  if (
    /investor relations|\b(?:NYSE|NASDAQ)\s*:|franchis(?:e|ing) opportunit|own a franchise/i.test(text) ||
    linksTo(/^(find a|our \d{2,}|all) (?:store|location|branch|office|dealer)s?|store locator/i)
  )
    return { is: "large", signs: ["Looks like a chain or a national company"] };

  let points = 0;
  const signs: string[] = [];
  const add = (n: number, sign: string) => {
    points += n;
    signs.push(sign);
  };
  if (known.solo) points -= 2;
  // These need premises or staff to exist at all, however little their website says.
  else if (/^(Industry|Health|Places to stay)/.test(known.category ?? "")) points += 2;
  else if (/^(Food|Cars|Legal|Property)/.test(known.category ?? "")) points += 1;
  if ((known.places ?? 1) > 1) add(2, `${known.places} addresses in town`);
  if (linksTo(/\b(careers?|jobs|employment|join our team|we'?re hiring|now hiring)\b/i)) add(3, "Hires staff");
  if (linksTo(/\b(our (?:team|staff|doctors|attorneys|people|crew)|meet the|staff|team|leadership|board)\b/i))
    add(2, "Has a team page");
  if (linksTo(/\b(our )?locations\b/i)) add(2, "More than one location");
  if (linksTo(/\b(commercial|industrial|wholesale|projects|portfolio|clients)\b/i))
    add(1, "Works for other businesses or on larger jobs");
  const since =
    /\b(?:since|established(?: in)?|est\.?|founded(?: in)?|serving [\w ,]{2,40}? since)\s*(1[89]\d\d|20[012]\d)\b/i.exec(
      text,
    )?.[1];
  const overYears =
    /\b(?:over|more than|for)?\s*(\d{2,3})\+?\s*years(?: of)? (?:experience|in business|serving|of service|combined)/i.exec(
      text,
    )?.[1];
  const age = since ? now.getFullYear() - Number(since) : overYears ? Number(overYears) : 0;
  if (age >= 10 && age < 200)
    add(age >= 25 ? 3 : 2, since ? `In business since ${since}` : `About ${age} years of experience`);
  if (/\b(?:lic(?:ense)?\.?\s*(?:#|no\.?|number)|CSLB)\s*:?\s*#?\s*[A-Z]?\d{5,}/i.test(text))
    add(1, "Licensed contractor");
  const host = /^(?:https?:)?\/\//;
  const pages = new Set(
    links
      .filter((l) => !host.test(l.to) && !/^(mailto|tel|javascript):/.test(l.to) && l.to.length > 1)
      .map((l) => l.to),
  ).size;
  if (pages >= 15) add(2, `${pages} pages linked from the front page`);
  else if (pages >= 7) points += 1;
  const is = points >= 6 ? "established" : points >= (known.solo ? 2 : 1) ? "small" : "tiny";
  if (signs.length === 0) signs.push("Nothing on the front page suggests staff, history or several services");
  return { is, signs };
}

/** Words that say what kind of organization it is, not which one. */
const COMMON = new Set(
  "the and for inc llc llp corp company group service services associates office offices law firm attorney attorneys legal construction contractor contractors painting plumbing electric electrical roofing builders building concrete landscape landscaping real estate realty properties property management foundation center centre club association society church school academy studio shop store dental care home homes auto repair california bay area north south east west family general professional".split(
    " ",
  ),
);
const flat = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "");

/**
 * Whether a page looks like someone else's. Two things give it away: the page never uses any word of their name, or
 * it gives addresses in other states and never mentions their town or state. Anything less is left alone, since a
 * business often trades under a shorter name than the one on a list.
 */
export function doubtOf(page: Page, known: Known): string | undefined {
  if (!known.name) return undefined;
  const town = flat(known.city ?? "");
  const words = known.name
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !COMMON.has(w) && flat(w) !== town);
  let host = "";
  try {
    host = new URL(page.url).hostname;
  } catch {
    // An address that cannot be read has no name in it.
  }
  // Everything the page carries, seen or not: titles, picture captions and the details written for search engines.
  const all = flat(`${host} ${page.html.replace(/<(script|style)\b(?![^>]*ld\+json)[\s\S]*?<\/\1>/gi, " ")}`);
  if (words.length > 0 && !words.some((w) => all.includes(w)))
    return `The page never mentions ${known.name}, so it may be someone else’s website.`;
  if (!known.state || !town) return undefined;
  const text = strip(page.html);
  const elsewhere = [...text.matchAll(/,\s*([A-Z]{2})\.?\s+\d{5}\b/g)].map((m) => m[1]!);
  const here = new RegExp(`\\b${known.state}\\b`).test(text) || /california/i.test(text) || all.includes(town);
  if (elsewhere.length > 0 && !elsewhere.includes(known.state.toUpperCase()) && !here)
    return `The page gives an address in ${elsewhere[0]} and never mentions ${known.city}, so it may be another business with the same name.`;
  return undefined;
}

const PARKED =
  /domain (?:name )?(?:is |may be )?(?:for sale|parked)|buy this domain|this domain has expired|website coming soon|site (?:is )?under construction|account (?:has been )?suspended|parkingcrew|sedoparking|hugedomains|future home of|default web page|welcome to nginx|apache2 (?:ubuntu|debian) default/i;

export function judge(page: Page, kind: string, now = new Date(), known: Known = {}): AuditResult {
  const { html } = page;
  const text = strip(html);
  // Frames and script-only pages hold their words elsewhere, so an empty body is not always a dead site.
  const shell = /<frameset\b|<div id=["'](root|app|__next)["']/i.test(html);
  const loads = page.status >= 200 && page.status < 400 && (text.length > 40 || shell);
  const parked = loads && text.length < 1500 && PARKED.test(`${text} ${html.slice(0, 4000)}`);
  if (!loads || parked) {
    return {
      at: now.getTime(),
      url: page.url,
      loads: false,
      ...(parked ? { parked } : {}),
      gap: MAX_GAP - 2,
      checks: [
        {
          key: "loads",
          label: "Site loads",
          ok: false,
          note: parked
            ? "The address leads to an empty or parked page."
            : page.status === 0
              ? "It did not respond."
              : `It answered with status ${page.status} or an empty page.`,
        },
      ],
    };
  }

  const doubt = doubtOf(page, known);
  const links = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map(
    (m) => `${m[0].slice(0, 300)} ${strip(m[1] ?? "")}`,
  );
  const controls = [...links, ...[...html.matchAll(/<button\b[\s\S]*?<\/button>/gi)].map((m) => strip(m[0]))];
  const offers = (pattern: RegExp) => controls.some((control) => pattern.test(control));
  const title = strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");
  const description =
    /<meta[^>]+name=["']description["'][^>]*content=(?:"[^"]{20,}|'[^']{20,})/i.test(html) ||
    /<meta[^>]+content=(?:"[^"]{20,}"|'[^']{20,}')[^>]*name=["']description["']/i.test(html);
  const year = copyrightYear(strip(yearWritten(html, now)));
  const secure = page.url.startsWith("https://");
  const phones = /<meta[^>]+name=["']?viewport/i.test(html);
  const reachable = offers(/contact|mailto:|tel:/i) || /\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(text);
  const donate = offers(/donat|\bgive\b|giving|contribut/i);
  const join = offers(/volunteer|get involved|join us|membership/i);

  const checks: AuditCheck[] = [
    { key: "loads", label: "Site loads", ok: true, note: `Answered in ${(page.ms / 1000).toFixed(1)}s.` },
    {
      key: "secure",
      label: "Secure connection",
      ok: secure,
      note: secure ? "Uses https." : "Browsers mark it “Not secure”.",
    },
    {
      key: "mobile",
      label: "Set up for phones",
      ok: phones,
      note: phones ? "Has a phone layout setting." : "No phone layout, so text will look tiny on a phone.",
    },
    {
      key: "speed",
      label: "Responds quickly",
      ok: page.ms < 2500,
      note: `First response took ${(page.ms / 1000).toFixed(1)}s.`,
    },
    {
      key: "title",
      label: "Clear page title",
      ok: title.length >= 8 && !/^(home|untitled|index|welcome)\b.{0,6}$/i.test(title),
      note: title ? `“${title.slice(0, 80)}”` : "No title for search results.",
    },
    {
      key: "description",
      label: "Search description",
      ok: description,
      note: description ? "Has one." : "Google has to guess what to show.",
    },
    ...(kind === "charity"
      ? [
          {
            key: "donate",
            label: "Easy to donate",
            ok: donate,
            note: donate ? "Has a donate link." : "No donate link on the homepage.",
          },
          {
            key: "volunteer",
            label: "Easy to get involved",
            ok: join,
            note: join ? "Has a way to get involved." : "No volunteer or get involved link on the homepage.",
          },
        ]
      : []),
    {
      key: "contact",
      label: "Easy to contact",
      ok: reachable,
      note: reachable ? "Contact details are easy to find." : "No contact link, phone or email on the homepage.",
    },
    {
      key: "fresh",
      label: "Looks up to date",
      ok: year === undefined || year >= now.getFullYear() - 1,
      note: year === undefined ? "No date to judge by." : `The footer says ${year}.`,
    },
  ];

  const gap = checks.reduce((sum, check) => sum + (check.ok ? 0 : (WEIGHT[check.key] ?? 0)), 0);
  return {
    at: now.getTime(),
    url: page.url,
    loads,
    checks,
    gap: Math.min(gap, MAX_GAP - 4),
    dated: datedness(html, now),
    ...(doubt ? { doubt } : {}),
    photos: picturesOf(photoCandidates(html, page.url)),
    // Pages drawn by a script say too little here to judge a size from.
    ...(text.length >= 200 ? { size: sizeOf(html, known, now) } : {}),
  };
}

/** Contact details a site publishes about itself. */
export function contactsIn(html: string): { email?: string; phone?: string } {
  const email =
    /mailto:([^"'?>\s]+@[^"'?>\s]+\.[a-z]{2,})/i.exec(html)?.[1] ??
    // Older sites often write it out without a link.
    [...strip(html).matchAll(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|biz|us|info|co)\b/gi)]
      .map(([one]) => one)
      .find((one) => !/example|yourdomain|domain\.com|sentry|wixpress|name@|email@/i.test(one));
  const phone = /tel:\+?([\d().\-\s%]{10,})/i.exec(html)?.[1];
  let address: string | undefined;
  try {
    address = email && decodeURIComponent(email).toLowerCase();
  } catch {
    // A badly written link on their page is no reason to fail the check.
  }
  return {
    ...(address ? { email: address } : {}),
    ...(phone ? { phone: phone.replace(/%20/g, " ").trim() } : {}),
  };
}

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(1)
    .find((v) => v !== undefined);
const absolute = (url: string | undefined, base: string) => {
  try {
    const full = new URL((url ?? "").replaceAll("&amp;", "&").trim(), base);
    return /^https?:$/.test(full.protocol) ? full : undefined;
  } catch {
    return undefined;
  }
};

// "index.html" is the front page again under another name.
const plain = (path: string) => path.replace(/\/(index|default|home)\.(html?|php|aspx?)$/i, "/");

/** The inner pages that say the most about an organization, best first. */
export function pagesWorthReading(html: string, base: string, most = 5): string[] {
  const home = new URL(base);
  const found = new Map<string, number>();
  const ORDER =
    /(about|who-we|our-story|history)|(service|what-we|program|product|menu|practice|treatment|class|capabilit)|(team|staff|doctor|people)|(testimonial|review|project|gallery|portfolio)|(contact|location|hours|visit)/i;
  for (const [tag, says] of [...html.matchAll(/<(?:a|frame|area)\b[^>]*>(?:([\s\S]*?)<\/a>)?/gi)].map(
    (m) => [m[0].slice(0, 600), m[1] ?? ""] as const,
  )) {
    const url = absolute(attribute(tag, "href") ?? attribute(tag, "src"), base);
    if (!url || url.hostname.replace(/^www\./, "") !== home.hostname.replace(/^www\./, "")) continue;
    if (
      /\.(pdf|jpe?g|png|gif|docx?|zip|mp4|ics)$/i.test(url.pathname) ||
      /login|cart|checkout|privacy|terms/i.test(url.pathname)
    )
      continue;
    url.hash = "";
    if (plain(url.pathname) === plain(home.pathname) && url.search === home.search) continue;
    const group = ORDER.exec(`${url.pathname} ${pageText(says)}`);
    const rank = /<frame/i.test(tag) ? 0 : group ? group.slice(1).findIndex(Boolean) + 1 : 9;
    if (!found.has(url.href) || found.get(url.href)! > rank) found.set(url.href, rank);
  }
  // One of each kind first, so five services pages do not crowd out the story and the contact details.
  const seen = new Map<number, number>();
  return [...found]
    .map(([url, rank]) => {
      const nth = seen.get(rank) ?? 0;
      seen.set(rank, nth + 1);
      return { url, at: rank + nth * 10 };
    })
    .toSorted((a, b) => a.at - b.at)
    .slice(0, most)
    .map((p) => p.url);
}
