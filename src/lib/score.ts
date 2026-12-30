import type { AuditResult, Size } from "./audit.ts";
import { ENOUGH } from "./photos.ts";
import type { Tone } from "./plans.ts";
import { areaCredit } from "./towns.ts";
import { type Trade, tradeOf } from "./trades.ts";

export interface Scorable {
  readonly kind: string;
  readonly name?: string | null;
  /** The place list's own label for what the business does. */
  readonly leaf?: string | null;
  /** What a typical household in their town earns in a year. */
  readonly areaIncome?: number | null;
  readonly category?: string | null;
  readonly revenue: number | null;
  readonly ntee: string | null;
  readonly filedThrough: number | null;
  readonly websiteStatus: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly contactName: string | null;
  readonly introducedBy: string | null;
  readonly audit: AuditResult | null;
  readonly solo?: boolean;
  readonly places?: number;
  readonly confidence?: number | null;
  /** Where a lead came from. Both are null when you added it by hand. */
  readonly placeId?: string | null;
  readonly ein?: string | null;
}

export interface ScorePart {
  readonly label: string;
  readonly points: number;
  readonly of: number;
  readonly why: string;
  /** False when we are guessing because the facts are not in yet. */
  readonly known: boolean;
}

/** The first letter of the IRS category code. */
export const CATEGORIES: Record<string, string> = {
  A: "Arts and culture",
  B: "Education",
  C: "Environment",
  D: "Animals",
  E: "Health",
  F: "Mental health",
  G: "Diseases and disorders",
  H: "Medical research",
  I: "Crime and legal",
  J: "Employment",
  K: "Food and nutrition",
  L: "Housing and shelter",
  M: "Public safety",
  N: "Sports and recreation",
  O: "Youth development",
  P: "Human services",
  Q: "International",
  R: "Civil rights",
  S: "Community improvement",
  T: "Philanthropy",
  U: "Science",
  V: "Social science",
  W: "Public benefit",
  X: "Religion",
  Y: "Mutual benefit",
  Z: "Unclassified",
};
/** What an organization does: the IRS code of a charity, or the kind of business. */
export const categoryOf = (p: { ntee: string | null; category?: string | null }) =>
  p.category ?? (p.ntee ? CATEGORIES[p.ntee[0]!.toUpperCase()] : undefined);

/** Groups that live on donors, volunteers, events and sponsors gain the most from a better site. Out of 15. */
const UPSIDE: Record<string, number> = {
  A: 13,
  B: 10,
  C: 13,
  D: 15,
  E: 10,
  F: 11,
  G: 13,
  K: 15,
  L: 12,
  M: 9,
  N: 13,
  O: 15,
  P: 13,
  S: 11,
  T: 7,
  X: 7,
  Y: 3,
};

/** Below this a charity has no room for a monthly plan. Far above the second, it has a web team of its own. */
export const REVENUE_FLOOR = 250_000;
const REVENUE_CEILING = 25_000_000;

export const sizeFrom = (p: Scorable): Size | undefined => p.audit?.size?.is;
/** How old the website looks, from 0 to 10. */
export const datedFrom = (audit: AuditResult): number => audit.dated?.points ?? 0;

/** Services an owner builds a site on by themselves. A studio can plainly do better than these. */
const SELF_MADE = new Set(["Wix", "GoDaddy", "Weebly", "Google Sites", "Homestead", "WordPress.com"]);

/** What line of work a lead is in. A charity is judged by how much it leans on donors, volunteers and events. */
export function tradeFor(p: Scorable): Trade {
  const letter = p.ntee?.[0]?.toUpperCase();
  if (!p.category && letter) {
    const label = CATEGORIES[letter] ?? "Charity";
    return {
      key: "charity",
      label,
      points: Math.min(18, (UPSIDE[letter] ?? 8) + 3),
      why: `${label}: a charity, judged by how much it relies on donors, volunteers and events.`,
    };
  }
  return tradeOf(p);
}

function tradePart(p: Scorable): ScorePart {
  const trade = tradeFor(p);
  return {
    label: "The kind of business we want",
    of: 30,
    // A line of work is ranked out of 25. It counts for a little more than any other part.
    points: Math.round(trade.points * 1.2),
    why: `${trade.label}. ${trade.why}`,
    known: trade.key !== "other",
  };
}

/** How long they have plainly been around, from whatever says so: their site, their licence or their address. */
function yearsOf(p: Scorable, now: Date): number {
  const { since, licence, founded } = p.audit?.signals ?? {};
  const first = Math.min(...[since, licence?.about, founded].filter((year): year is number => !!year), Infinity);
  return Number.isFinite(first) ? now.getFullYear() - first : 0;
}

function establishedPart(p: Scorable, now: Date): ScorePart {
  const base = { label: "Established", of: 30 };
  const r = p.revenue;
  if (r) {
    const points = r < 100_000 ? 2 : r < REVENUE_FLOOR ? 10 : 30;
    return { ...base, points, why: `Reported revenue of about $${r.toLocaleString("en-US")}.`, known: true };
  }
  const size = sizeFrom(p);
  if (!size)
    return p.filedThrough || p.ntee
      ? { ...base, points: 3, why: "No revenue on file with the IRS.", known: false }
      : {
          ...base,
          points: p.solo ? 6 : 13,
          why: p.solo ? "This kind of work is often one person." : "Unknown until their website is graded.",
          known: false,
        };
  const years = yearsOf(p, now);
  const long = years >= 20 ? 4 : years >= 10 ? 2 : 0;
  const says = `${p.audit?.size?.signs.slice(0, 3).join(". ")}.`;
  // A larger firm is harder to sell to but worth more, so it scores the same as any established one.
  const points = Math.min(30, { tiny: 4, small: 14, established: 26, large: 26 }[size] + long);
  return {
    ...base,
    points,
    why: `${{ tiny: "Looks very small", small: "Small but real", established: "Established", large: "Large" }[size]}. ${says}${long ? ` Around for about ${years} years.` : ""}`,
    known: true,
  };
}

/**
 * How much better Studio could make their site. A dated site scores highest, but a recent one still scores: a
 * business does not need a bad website to be worth writing to, only one a studio can clearly improve.
 */
function roomPart(p: Scorable): ScorePart {
  const base = { label: "Room for a better site", of: 20 };
  if (p.websiteStatus === "none")
    return {
      ...base,
      points: 8,
      why: "No website. Some of these want one, but many have decided they do not need it.",
      known: true,
    };
  if (!p.audit) return { ...base, points: 9, why: "Website not graded yet, so this is a middle guess.", known: false };
  if (p.audit.parked)
    return { ...base, points: 3, why: "Their address leads to an empty or parked page.", known: true };
  if (!p.audit.loads)
    return { ...base, points: 5, why: "Their website does not load. Check that they are still open.", known: true };
  if (p.audit.doubt)
    return { ...base, points: 9, why: `${p.audit.doubt} A middle guess until that is settled.`, known: false };
  const dated = datedFrom(p.audit);
  const failed = p.audit.checks.filter((c) => !c.ok).map((c) => c.label.toLowerCase());
  const { platform, madeBy } = p.audit.signals ?? {};
  const selfMade = platform && SELF_MADE.has(platform);
  // A recent site credited to an agency means someone is already paid to look after it.
  const kept = madeBy && dated < 2;
  const points = Math.round(5 + dated * 1.1 + Math.min(4, p.audit.gap * 0.3) + (selfMade ? 3 : 0) - (kept ? 2 : 0));
  const look = dated >= 7 ? "Very dated" : dated >= 4 ? "Dated" : dated >= 2 ? "Showing its age" : "Built recently";
  return {
    ...base,
    points: Math.max(3, Math.min(20, points)),
    why: `${look}.${failed.length ? ` Needs work: ${failed.join(", ")}.` : " Passes every check."}${selfMade ? ` Built on ${platform}, most likely by the owner.` : ""}${kept ? ` Credited to ${madeBy}, who may still look after it.` : ""}`,
    known: true,
  };
}

function activityPart(p: Scorable, now: Date): ScorePart {
  const base = { label: "Active", of: 10 };
  if (p.filedThrough) {
    const year = Math.floor(p.filedThrough / 100);
    const age = now.getFullYear() * 12 + now.getMonth() + 1 - (year * 12 + (p.filedThrough % 100));
    return { ...base, points: age <= 24 ? 10 : age <= 36 ? 6 : 1, why: `Latest filing covers ${year}.`, known: true };
  }
  if (isQuiet(p, now))
    return {
      ...base,
      points: 3,
      why: `The newest date on their website is ${p.audit!.signals!.lastYear}. Check they are open before you write.`,
      known: true,
    };
  const life = p.audit?.signals?.life;
  if (life && (p.confidence ?? 1) >= 0.75)
    return { ...base, points: 10, why: `${life}, so they look active.`, known: true };
  if (p.confidence)
    return {
      ...base,
      points: p.confidence >= 0.9 ? 9 : p.confidence >= 0.75 ? 7 : 4,
      why:
        p.confidence >= 0.9
          ? "Several sources list them as open."
          : "Listed as open, but check before you get in touch.",
      known: true,
    };
  return { ...base, points: 4, why: "Nothing on record. Check that they are open.", known: false };
}

function reachPart(p: Scorable): ScorePart {
  const points = p.introducedBy ? 10 : Math.min(10, (p.email ? 4 : 0) + (p.phone ? 3 : 0) + (p.contactName ? 3 : 0));
  const have = [p.email && "email", p.phone && "phone", p.contactName && "a named contact"].filter(Boolean);
  return {
    label: "Easy to reach",
    of: 10,
    points,
    why: p.introducedBy
      ? `${p.introducedBy} can introduce you.`
      : have.length
        ? `You have ${have.join(", ")}.`
        : "No contact details yet.",
    known: points > 0,
  };
}

export interface Extra {
  readonly points: number;
  readonly label: string;
  readonly why: string;
}

/** Good signs that most leads do not have. They only ever add, so missing one is never held against anybody. */
export function extrasOf(p: Scorable, now = new Date()): Extra[] {
  const { spends, since, reviews } = p.audit?.signals ?? {};
  const out: Extra[] = [];
  if (spends?.length)
    out.push({
      points: 6,
      label: "Pays to be found",
      why: `Their website has code for ${spends.join(" and ")}, so they have spent money on getting customers online.`,
    });
  if (reviews && reviews >= 20)
    out.push({
      points: reviews >= 100 ? 4 : reviews >= 50 ? 3 : 2,
      label: "Well reviewed",
      why: `Their website counts ${reviews.toLocaleString("en-US")} customer reviews, so they have plenty of customers and care how they look to new ones.`,
    });
  const years = since ? now.getFullYear() - since : 0;
  if (years >= 15)
    out.push({
      points: years >= 25 ? 3 : 2,
      label: "Around a long time",
      why: `Their web address was registered in ${since}.`,
    });
  const photos = p.audit?.photos;
  if (photos && photos.large >= ENOUGH)
    out.push({
      points: 3,
      label: "Photos to build with",
      why: `Their website has ${photos.large} large photos, enough to design a new site around without a shoot.`,
    });
  const area = areaCredit(p.areaIncome);
  if (area) out.push({ label: "Well-off town", ...area });
  return out;
}

/**
 * A dated website whose newest date is years back. They may have retired, so it is not worth a first email. An
 * established business that several sources list as open is the exception: there a stale site is the opening.
 */
export function isQuiet(p: Pick<Scorable, "audit" | "confidence">, now = new Date()): boolean {
  const { life, lastYear } = p.audit?.signals ?? {};
  const size = p.audit?.size?.is;
  if ((size === "established" || size === "large") && (p.confidence ?? 0) >= 0.9) return false;
  return !!p.audit?.loads && !life && !!lastYear && now.getFullYear() - lastYear >= 3 && datedFrom(p.audit) >= 4;
}

/** Free addresses on a site builder. Whoever has not bought a name of their own will not pay for a website. */
const FREE_ADDRESS =
  /(^|\.)(homestead\.com|wixsite\.com|weebly\.com|godaddysites\.com|business\.site|square\.site|blogspot\.com|wordpress\.com|sites\.google\.com|webnode\.page|site123\.me)$/i;
const hostOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
};

/** Best potential clients first. Every part says why, so a score can be argued with. */
export function score(
  p: Scorable,
  now = new Date(),
): { total: number; parts: ScorePart[]; extras: Extra[]; complete: number } {
  const parts = [tradePart(p), establishedPart(p, now), roomPart(p), activityPart(p, now), reachPart(p)];
  const extras = extrasOf(p, now);
  return {
    total: Math.min(
      100,
      [...parts, ...extras].reduce((sum, part) => sum + part.points, 0),
    ),
    parts,
    extras,
    complete: Math.round((parts.filter((part) => part.known).length / parts.length) * 100),
  };
}

export type Fit = "good" | "unsure" | "weak" | "none" | "small" | "large" | "modern" | "gone" | "quiet" | "doubt";
export const FIT: readonly { value: Exclude<Fit, "good"> | "best" | "any"; label: string }[] = [
  { value: "best", label: "Strong leads" },
  { value: "weak", label: "Not strong enough" },
  { value: "unsure", label: "Not graded yet" },
  { value: "modern", label: "Website is fine, and not strong otherwise" },
  { value: "none", label: "No website" },
  { value: "small", label: "Too small" },
  { value: "large", label: "A chain or a national company" },
  { value: "quiet", label: "No recent sign of life" },
  { value: "gone", label: "Website is down" },
  { value: "doubt", label: "Website may not be theirs" },
  { value: "any", label: "Everyone" },
];

/** The least a graded lead must score to be shown. Raise it for fewer, stronger leads. */
export const BAR = 76;
/**
 * Outside the kinds of business Studio goes after, a lead has to be stronger to be shown: a shop or a supplier
 * with a very old site is still a harder sale than a builder with a recent one.
 */
export const OFF_LIST = { below: 13, bar: 84 } as const;
/** Below this the list of places is not sure they are open. */
const SURE = 0.75;

/** Whether to show a lead at all. Someone you added yourself or were introduced to is never hidden. */
export function fitOf(p: Scorable, total: number, now = new Date()): Fit {
  if (p.introducedBy || (p.placeId === null && p.ein === null)) return "good";
  const size = p.revenue ? undefined : sizeFrom(p);
  // Large here means a chain or a national name, whose website is decided somewhere else. A big local firm is
  // welcome: it is only harder to sell to.
  if (size === "large" || (p.revenue ?? 0) > REVENUE_CEILING || p.audit?.signals?.network) return "large";
  if (FREE_ADDRESS.test(hostOf(p.audit?.url))) return "small";
  const unfunded = (p.ntee || p.filedThrough) && (p.revenue ?? 0) < REVENUE_FLOOR;
  // A charity without a revenue figure can still show on its website that it is bigger than that.
  if ((unfunded && size !== "established") || size === "tiny" || p.audit?.parked) return "small";
  if (p.websiteStatus === "none") return "none";
  if (!p.audit) {
    // Not worth a visit: most often one person, perhaps closed, or no way to reach them.
    if (p.solo) return "small";
    return (p.confidence ?? 1) < SURE || (p.placeId && !p.phone && !p.email) ? "weak" : "unsure";
  }
  if (!p.audit.loads) return "gone";
  // Graded on someone else's page, the score means nothing. Correct the address and grade again.
  if (p.audit.doubt) return "doubt";
  if (isQuiet(p, now)) return "quiet";
  if (total >= (tradeFor(p).points < OFF_LIST.below ? OFF_LIST.bar : BAR)) return "good";
  // Said apart from the other near misses, because here the website itself is the reason.
  return datedFrom(p.audit) < 2 && p.audit.gap <= 6 ? "modern" : "weak";
}

export function assess(p: Scorable, now = new Date()): { score: number; fit: Fit; trade: string } {
  const { total } = score(p, now);
  return { score: total, fit: fitOf(p, total, now), trade: tradeFor(p).key };
}

/** How a lead's website looks, in a word or two, for lists. */
export function websiteLook(p: Pick<Scorable, "websiteStatus" | "audit">): { label: string; tone: Tone } {
  if (p.websiteStatus === "none") return { label: "No website", tone: "gray" };
  if (!p.audit) return { label: "Not graded", tone: "gray" };
  if (p.audit.parked) return { label: "Empty page", tone: "gray" };
  if (!p.audit.loads) return { label: "Down", tone: "gray" };
  if (p.audit.doubt) return { label: "May not be theirs", tone: "amber" };
  const dated = datedFrom(p.audit);
  // Bright means good for us: the worse the website, the better the lead.
  if (dated >= 7) return { label: "Very dated", tone: "green" };
  if (dated >= 4) return { label: "Dated", tone: "green" };
  if (dated >= 2 || p.audit.gap >= 9) return { label: "Showing its age", tone: "amber" };
  return { label: "Fine as it is", tone: "gray" };
}

export const SIZE_LABEL: Record<Size, string> = {
  tiny: "Very small",
  small: "Small",
  established: "Established",
  large: "Large",
};
