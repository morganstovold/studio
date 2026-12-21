/** The most first emails a day, whatever Settings says. One mailbox carries clients too, so it must stay trusted. */
export const HARD_DAILY_LIMIT = 10;
export const MAX_TOUCHES = 3;
/** Days without a reply before a lead comes back up, to call, visit or write again. Nothing is ever sent by itself. */
export const FOLLOW_UP_DAYS = 5;

interface DraftInput {
  readonly name: string;
  readonly contactName: string | null;
  readonly introducedBy: string | null;
  readonly websiteStatus: string;
  readonly conceptUrl: string | null;
  readonly senderName: string;
  /** Who the sender is, in their own words. */
  readonly about?: string;
  /** A nonprofit has nobody called the owner, so the line asking to pass the email on is worded for that. */
  readonly charity?: boolean;
  readonly touch: number;
}

/**
 * How an email opens. A first name for most people, "Dr. Heath" for a doctor, since a stranger writing to a dentist
 * by first name reads wrong. Letters after a comma, as in "Bradford Heath, D.D.S.", are left out.
 */
export function greeting(name: string | null | undefined): string {
  const words = (name ?? "").split(",")[0]!.trim().split(/\s+/).filter(Boolean);
  const doctor = /^dr\.?$/i.test(words[0] ?? "");
  if (!words.length || (doctor && words.length === 1)) return "Hi,";
  if (doctor) return `Hi Dr. ${words.at(-1)},`;
  return `Hi ${words[0]},`;
}

/**
 * A short first email: who is writing, why, and one question. It offers to design a preview; the preview itself is
 * made once they say yes. Only when a version has already been shared does it carry the link instead.
 * Used when Claude is not connected.
 */
/**
 * Most of these go to a shared inbox, where the reader is often not the one who decides. This tells them, in plain
 * words, what to do with it.
 */
export const passOn = (charity = false) =>
  charity
    ? "If this isn't yours to decide, could you please forward it to whoever is in charge?"
    : "If you're not the owner, could you please forward this to them?";

export function plainDraft(d: DraftInput): { subject: string; body: string } {
  const first = d.senderName.split(" ")[0] ?? d.senderName;
  const hello = greeting(d.contactName);
  if (d.touch > 0) {
    return {
      subject: `A new home page for ${d.name}`,
      body: `${hello}\n\nI wrote a little while ago about a new website for ${d.name}. ${d.conceptUrl ? `The preview I put together is still here:\n\n${d.conceptUrl}` : "I'd still be glad to put together a free preview for you."}\n\nIf it isn't for you, just say so and I won't write again.\n\n${first}`,
    };
  }
  const intro = d.introducedBy ? `${d.introducedBy} suggested I get in touch. ` : "";
  const about = d.about?.trim() ?? "";
  // Their own words come first. The trade is only spelled out when those words do not already say it.
  const who = SAYS_TRADE.test(about)
    ? `${intro}My name is ${d.senderName}. ${about}`
    : `${intro}My name is ${d.senderName}, and I build websites for local businesses and nonprofits.${about ? ` ${about}` : ""}`;
  const source = d.websiteStatus === "none" ? "" : ", using the words and photos already on your site";
  // What a new site is for, in their terms. No fault is named: it is not their main concern, and we could be wrong.
  const offer = d.conceptUrl
    ? `I went ahead and made a preview of what a new website for ${d.name} could look like${source}:\n\n${d.conceptUrl}\n\n${WHY} It is only a preview, not a finished site, so anything in it can change, and it costs nothing to look.`
    : d.websiteStatus === "none"
      ? `I could not find a website for ${d.name}, and I would like to design a free preview of what one could look like. ${WHY} It costs nothing, and there is nothing to decide until you have seen it.`
      : `I would like to design a free preview of what a new website for ${d.name} could look like. ${WHY} It costs nothing, and there is nothing to decide until you have seen it.`;
  return {
    subject: d.conceptUrl ? `A preview I made for ${d.name}` : `A website preview for ${d.name}`,
    body: `${hello}\n\n${who}\n\n${offer}\n\n${askOf(Boolean(d.conceptUrl))}\n\n${passOn(d.charity)}\n\n${first}`,
  };
}

/** An email you often send, filled in for one company and still yours to change. */
export interface MailTemplate {
  readonly key: string;
  readonly label: string;
  readonly subject: string;
  readonly body: string;
}

/**
 * The emails worth starting from for one company. Only those that have something to link to are offered, so a
 * template never goes out with a hole in it.
 */
export function mailTemplates(d: {
  company: string;
  contactName?: string | null;
  senderName: string;
  /** Goes under your name, so they can call instead of typing. */
  phone?: string | null;
  /** Their private page, when it is switched on. */
  portalUrl: string | null;
  /** The shared design, when one is shared. */
  previewUrl: string | null;
  /** An agreement is on their page, waiting to be signed. */
  agreementWaiting: boolean;
}): MailTemplate[] {
  const hello = greeting(d.contactName);
  const first = d.senderName.split(" ")[0] ?? d.senderName;
  const mail = (key: string, label: string, subject: string, ...paragraphs: string[]): MailTemplate => ({
    key,
    label,
    subject,
    body: [hello, ...paragraphs, d.phone?.trim() ? `${first}\n${d.phone.trim()}` : first].join("\n\n"),
  });
  return [
    ...(d.previewUrl
      ? [
          mail(
            "preview",
            "Share the preview",
            `The preview for ${d.company}`,
            `Here is the preview of what a new website for ${d.company} could look like:`,
            d.previewUrl,
            "It is only a preview, not a finished site, so anything in it can change. Tell me what you like and what you would do differently.",
          ),
        ]
      : []),
    ...(d.portalUrl
      ? [
          mail(
            "portal",
            "Share their private page",
            `Your page for ${d.company}`,
            `I set up a private page for ${d.company}. Everything between us is kept there in one place: the design, the agreement, and anything to pay.`,
            d.portalUrl,
            "The link is yours alone, so there is no password to remember. If anything on it is unclear, just reply to this email.",
          ),
        ]
      : []),
    ...(d.portalUrl && d.agreementWaiting
      ? [
          mail(
            "agreement",
            "Agreement ready to sign",
            `The agreement for ${d.company}`,
            `The agreement for ${d.company} is ready on your page:`,
            d.portalUrl,
            "You can read it there and download a copy, so take your time and go over it with anyone you like. When you are ready, you sign by typing your name on the page. If you would rather sign on paper, send me the signed copy and I will record it.",
            "Nothing is owed until it is signed.",
          ),
        ]
      : []),
  ];
}

/** A company's name as it reads in an address: "Benjamin's Boxing & Fit" becomes "benjamins-boxing-and-fit". */
export const slugOf = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "") || "company";

/** Why a new site is worth having, said once and without pointing at what is wrong with theirs. */
/** What to do next to win a company, for the Companies list. */
export interface NextStep {
  /** `todo` is yours today. `waiting` is theirs: a reply, or the day it comes back up. `aside` is one you set aside. */
  readonly kind: "todo" | "waiting" | "aside";
  readonly label: string;
  /** When a waiting one comes back up. */
  readonly at?: number;
}

export function nextStep(
  company: {
    /** Where its outreach stands. Empty for a company that is not being won that way. */
    outreach: string | null;
    touches: number;
    nextTouchAt: number | null;
    email: string | null;
    /** 2: a design they can open. 1: one only you can see. */
    design: number | null;
  },
  now = Date.now(),
): NextStep | null {
  const c = company;
  if (c.outreach === "contacted" && (c.touches >= 3 || (c.nextTouchAt ?? 0) > now))
    return c.nextTouchAt
      ? { kind: "waiting", label: "Waiting for a reply", at: c.nextTouchAt }
      : { kind: "waiting", label: "Waiting for a reply" };
  if (c.outreach === "not_now") return { kind: "aside", label: "Set aside" };
  if (c.outreach !== "queued" && c.outreach !== "contacted") return null;
  if (c.touches > 0) return { kind: "todo", label: "Follow up" };
  if (!c.email) return { kind: "todo", label: "Find an email, or call" };
  if (c.design === 2) return { kind: "todo", label: "Send the first email" };
  if (c.design === 1) return { kind: "todo", label: "Share the design" };
  return { kind: "todo", label: "Send the first email, or make a design" };
}

export const WHY =
  "A clean, modern site makes it easier for people to find you and to feel comfortable getting in touch.";

/** Whether the sender's own words already say they make websites. */
const SAYS_TRADE = /\bweb ?sites?\b/i;

/** The one line a first email ends on: what to do next, small enough to answer in a line. */
export const askOf = (hasPreview: boolean) =>
  hasPreview ? "If you like it, reply and we can talk about making it yours." : "Would you like me to make one?";

/**
 * Required on every first-contact email: where the sender is and how to stop. It sits straight under the name the
 * message is signed with, so the two read as one signature.
 */
export const footer = (address: string, more: readonly (string | undefined)[] = []) =>
  `\n${[...more.map((one) => one?.trim()).filter(Boolean), address].join("\n")}\n\nNot interested? Reply “no thanks” and I won't write again.`;

/** Someone asking us to stop, in the new part of their reply. */
export function asksToStop(body: string): boolean {
  const fresh =
    body.split(
      /\n\s*(?:On .{5,200}wrote:|-{2,}\s*Original Message|_{10,}|\*?From:[^\n]+\n\s*\*?(?:Sent|Date|To):|>)/i,
    )[0] ?? "";
  return /\b(unsubscribe|opt[ -]?out|no thanks|no, thank you|not interested|remove (?:me|us)|stop (?:emailing|contacting|writing)|do not (?:contact|email)|don'?t (?:contact|email|write))\b/i.test(
    fresh
      .replace(/[’]/g, "'")
      // Our own footer, quoted back without any marker, is not their answer.
      .replace(/not interested\?\s*reply\W+no thanks\W+and i won't write again/gi, ""),
  );
}
