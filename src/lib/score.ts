import type { AuditResult, Size } from "./audit.ts";
import { BUSINESS } from "./places.ts";
import type { Tone } from "./plans.ts";

export interface Scorable {
  readonly kind: string;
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

/** Below this a charity has no room for a monthly plan. Above the second, it has an agency already. */
export const REVENUE_FLOOR = 250_000;
const REVENUE_CEILING = 10_000_000;

export const sizeFrom = (p: Scorable): Size | undefined => p.audit?.size?.is;
/** How old the website looks, from 0 to 10. */
export const datedFrom = (audit: AuditResult): number => audit.dated?.points ?? 0;

function websitePart(p: Scorable): ScorePart {
  const base = { label: "Website worth replacing", of: 40 };
  if (p.websiteStatus === "none")
    return {
      ...base,
      points: 14,
      why: "No website. Some of these want one, but many have decided they do not need it.",
      known: true,
    };
  if (!p.audit) return { ...base, points: 14, why: "Website not graded yet, so this is a middle guess.", known: false };
  if (p.audit.parked)
    return { ...base, points: 4, why: "Their address leads to an empty or parked page.", known: true };
  if (!p.audit.loads)
    return { ...base, points: 8, why: "Their website does not load. Check that they are still open.", known: true };
  const dated = datedFrom(p.audit);
  const failed = p.audit.checks.filter((c) => !c.ok).map((c) => c.label.toLowerCase());
  const points = Math.round(dated * 2.5 + Math.min(15, p.audit.gap * 0.75));
  const look = dated >= 7 ? "Very dated" : dated >= 4 ? "Dated" : dated >= 2 ? "Showing its age" : "Built recently";
  return {
    ...base,
    points: Math.min(40, points),
    why: `${look}.${failed.length ? ` Needs work: ${failed.join(", ")}.` : " Passes every check."}`,
    known: true,
  };
}

function sizePart(p: Scorable): ScorePart {
  const base = { label: "Big enough to pay", of: 25 };
  const r = p.revenue;
  if (r) {
    const points = r < 100_000 ? 2 : r < REVENUE_FLOOR ? 8 : r <= 3_000_000 ? 25 : r <= 10_000_000 ? 15 : 5;
    const why = `Reported revenue of about $${r.toLocaleString("en-US")}.`;
    return { ...base, points, why: r > 3_000_000 ? `${why} Likely to have staff or an agency.` : why, known: true };
  }
  const size = sizeFrom(p);
  if (!size)
    return p.filedThrough || p.ntee
      ? { ...base, points: 3, why: "No revenue on file with the IRS.", known: false }
      : {
          ...base,
          points: p.solo ? 6 : 12,
          why: p.solo ? "This kind of work is often one person." : "Unknown until their website is graded.",
          known: false,
        };
  const says = `${p.audit?.size?.signs.slice(0, 3).join(". ")}.`;
  return {
    ...base,
    // Small firms are where the too-small and word-of-mouth ones sit, so one needs more going for it to show.
    points: { tiny: 4, small: 13, established: 25, large: 5 }[size],
    why: `${{ tiny: "Looks very small", small: "Small but real", established: "Established", large: "Probably too big" }[size]}. ${says}`,
    known: true,
  };
}

function upsidePart(p: Scorable): ScorePart {
  const category = categoryOf(p);
  const letter = p.ntee?.[0]?.toUpperCase();
  const points = (p.category ? BUSINESS[p.category] : letter && UPSIDE[letter]) || 9;
  return {
    label: "What a better site could bring",
    of: 15,
    points,
    why: !category
      ? "We do not know what they do."
      : p.ntee && !p.category
        ? `${category}: judged by how much it relies on donors, volunteers and events.`
        : `${category}: judged by how often people look online before they call or visit.`,
    known: category !== undefined && category !== "Unclassified",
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
  const { spends, since } = p.audit?.signals ?? {};
  const out: Extra[] = [];
  if (spends?.length)
    out.push({
      points: 8,
      label: "Pays to be found",
      why: `Their website has code for ${spends.join(" and ")}, so they have spent money on getting customers online.`,
    });
  const years = since ? now.getFullYear() - since : 0;
  if (years >= 15)
    out.push({
      points: years >= 25 ? 3 : 2,
      label: "Around a long time",
      why: `Their web address was registered in ${since}.`,
    });
  return out;
}

/** A dated website whose newest date is years back. They may have retired, so it is not worth a first email. */
export function isQuiet(p: Pick<Scorable, "audit">, now = new Date()): boolean {
  const { life, lastYear } = p.audit?.signals ?? {};
  return !!p.audit?.loads && !life && !!lastYear && now.getFullYear() - lastYear >= 3 && datedFrom(p.audit) >= 4;
}

/** Work won through bids, relationships or a congregation. A better website rarely brings these a customer. */
const BY_REFERRAL = new Set(["Industry and supply", "Business services", "Faith and community", "Religion"]);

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
  const parts = [websitePart(p), sizePart(p), upsidePart(p), activityPart(p, now), reachPart(p)];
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

export type Fit = "good" | "unsure" | "weak" | "none" | "small" | "large" | "modern" | "gone" | "referral" | "quiet";
export const FIT: readonly { value: Exclude<Fit, "good"> | "best" | "any"; label: string }[] = [
  { value: "best", label: "Strong leads" },
  { value: "weak", label: "Not strong enough" },
  { value: "unsure", label: "Not graded yet" },
  { value: "modern", label: "Website is fine" },
  { value: "none", label: "No website" },
  { value: "small", label: "Too small" },
  { value: "large", label: "Too big, or a chain" },
  { value: "referral", label: "Works by referral" },
  { value: "quiet", label: "No recent sign of life" },
  { value: "gone", label: "Website is down" },
  { value: "any", label: "Everyone" },
];

/** The least a graded lead must score to be shown. Raise it for fewer, stronger leads. */
export const BAR = 67;
/** Below this the list of places is not sure they are open. */
const SURE = 0.75;

/** Whether to show a lead at all. Someone you added yourself or were introduced to is never hidden. */
export function fitOf(p: Scorable, total: number, now = new Date()): Fit {
  if (p.introducedBy || (p.placeId === null && p.ein === null)) return "good";
  const size = p.revenue ? undefined : sizeFrom(p);
  if (size === "large" || (p.revenue ?? 0) > REVENUE_CEILING || p.audit?.signals?.network) return "large";
  if (BY_REFERRAL.has(categoryOf(p) ?? "")) return "referral";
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
  if (datedFrom(p.audit) < 4) return "modern";
  if (isQuiet(p, now)) return "quiet";
  return total >= BAR ? "good" : "weak";
}

export function assess(p: Scorable, now = new Date()): { score: number; fit: Fit } {
  const { total } = score(p, now);
  return { score: total, fit: fitOf(p, total, now) };
}

/** How a lead's website looks, in a word or two, for lists. */
export function websiteLook(p: Pick<Scorable, "websiteStatus" | "audit">): { label: string; tone: Tone } {
  if (p.websiteStatus === "none") return { label: "No website", tone: "gray" };
  if (!p.audit) return { label: "Not graded", tone: "gray" };
  if (p.audit.parked) return { label: "Empty page", tone: "gray" };
  if (!p.audit.loads) return { label: "Down", tone: "gray" };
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
