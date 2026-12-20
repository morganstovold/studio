export const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);

export const compactDollars = (dollars: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(dollars);

export const DAY = 86_400_000;

const dayStart = (time: number) => new Date(time).setHours(0, 0, 0, 0);

export function day(time: number, now = Date.now()): string {
  const days = Math.round((dayStart(time) - dayStart(now)) / DAY);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
  return new Date(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function ago(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 1440 * 7) return `${Math.floor(minutes / 1440)}d ago`;
  return day(time, now);
}

/** For the middle of a sentence: "today" and "just now", but still "Dec 22". */
export const upper = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
export const mid = (text: string) => text.replace(/^(Today|Tomorrow|Yesterday|Just now)/, (word) => word.toLowerCase());

/** The value a date input wants, in local time. */
export function dateInput(time: number | null | undefined): string {
  if (!time) return "";
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Midday, so a date never slips to its neighbour in another time zone. */
export const fromDateInput = (value: string) => (value ? new Date(`${value}T12:00:00`).getTime() : null);

const SMALL_WORDS = new Set(["of", "the", "and", "for", "in", "to", "a", "an", "at", "on"]);
const KEEP_UPPER = new Set(["PTA", "PTSA", "YMCA", "YWCA", "VFW", "USA", "US", "CA", "II", "III", "IV", "SF", "NAMI"]);

/** The IRS list is all capitals: "BENICIA COMMUNITY ACTION COUNCIL" reads better as a name. */
export function titleCase(shout: string): string {
  return shout
    .trim()
    .split(/\s+/)
    .map((word, at) => {
      if (KEEP_UPPER.has(word)) return word;
      const lower = word.toLowerCase();
      return at > 0 && SMALL_WORDS.has(lower)
        ? lower
        : lower.replace(/(^|[-/'&.])([a-z])/g, (_, a, b) => a + b.toUpperCase());
    })
    .join(" ")
    .replace(/'S\b/g, "'s");
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Whether a link opens on this computer only, because Studio is not online yet. */
export const onlyHere = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(url);
