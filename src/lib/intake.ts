/** The enquiry form on the front page: what a business tells the studio before anyone has spoken. */

export const INTAKE_LIMITS = { photos: 6, photoBytes: 8_000_000, totalBytes: 30_000_000, anHour: 8 } as const;

export interface Intake {
  readonly business: string;
  readonly kind: "business" | "charity";
  readonly contact: string;
  readonly email: string;
  readonly phone: string;
  readonly city: string;
  readonly website: string;
  /** What the new site should do for them. */
  readonly wants: string;
  /** What they do not like about the site they have. */
  readonly dislikes: string;
}

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replaceAll("\u0000", "").trim().slice(0, max) : "";

/** Their address as typed, made into one that opens. Empty when it is not a web address. */
export function webAddress(typed: string): string {
  const value = typed.trim();
  if (!value) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!/^https?:$/.test(url.protocol) || !/^[\w-]+(\.[\w-]+)+$/.test(url.hostname)) return "";
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
}

/** Checks what was typed. Returns the enquiry, or one sentence saying what to fix. */
export function readIntake(get: (name: string) => unknown): { intake: Intake } | { problem: string } {
  const website = clean(get("website"), 300);
  // What they came for, when it is not a website, is kept as the first line of what they want.
  const need = clean(get("need"), 40);
  const said = clean(get("wants"), 4000);
  const wants = said && need && need !== "A website" ? `Looking for: ${need}\n\n${said}` : said;
  const intake: Intake = {
    business: clean(get("business"), 120),
    kind: get("kind") === "charity" ? "charity" : "business",
    contact: clean(get("contact"), 120),
    email: clean(get("email"), 200).toLowerCase(),
    phone: clean(get("phone"), 40),
    city: clean(get("city"), 80),
    website: webAddress(website),
    wants,
    dislikes: clean(get("dislikes"), 4000),
  };
  if (!intake.business) return { problem: "Tell us the name of your business." };
  if (!intake.contact) return { problem: "Tell us your name." };
  if (!/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(intake.email))
    return { problem: "That email address does not look right." };
  if (website && !intake.website) return { problem: "That website address does not look right." };
  if (!intake.wants) return { problem: "Tell us a little about the site you want." };
  return { intake };
}

/** The enquiry as a note on the company, in their own words. */
export function intakeNote(intake: Intake, photos: number): string {
  const lines = [
    `From ${intake.contact}, ${intake.email}${intake.phone ? `, ${intake.phone}` : ""}`,
    intake.website ? `Current site: ${intake.website}` : "No website yet",
    "",
    "What they want",
    intake.wants,
  ];
  if (intake.dislikes) lines.push("", "What they do not like about their current site", intake.dislikes);
  if (photos) lines.push("", `They sent ${photos} ${photos === 1 ? "photo" : "photos"}.`);
  return lines.join("\n");
}

/** What kind of picture these bytes are, read from the file itself and not from its name. */
export function pictureType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  const word = (from: number) => String.fromCharCode(at(from), at(from + 1), at(from + 2), at(from + 3));
  if (word(0) === "RIFF" && word(8) === "WEBP") return "image/webp";
  return null;
}

export const intakeKey = (intakeId: string, n: number) => `intake/${intakeId}/${n}`;
