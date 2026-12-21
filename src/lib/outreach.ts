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
  readonly touch: number;
}

/**
 * A short first email: who is writing, why, and one question. It offers to design a preview; the preview itself is
 * made once they say yes. Only when a version has already been shared does it carry the link instead.
 * Used when Claude is not connected.
 */
export function plainDraft(d: DraftInput): { subject: string; body: string } {
  const first = d.senderName.split(" ")[0] ?? d.senderName;
  const hello = d.contactName ? `Hi ${d.contactName.split(" ")[0]},` : "Hi,";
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
  const offer = d.conceptUrl
    ? `I made a preview of what a new home page for ${d.name} could look like${source}:\n\n${d.conceptUrl}\n\nIt is only a preview, not a finished site, so anything in it can change, and it costs nothing to look.`
    : d.websiteStatus === "none"
      ? `I am writing because I could not find a website for ${d.name}, and I would like to design a free preview of one for you. It costs nothing, and there is nothing to decide until you have seen it.`
      : `I am writing because I would like to design a free preview of a new website for ${d.name}. It costs nothing, and there is nothing to decide until you have seen it.`;
  return {
    subject: d.conceptUrl ? `A preview I made for ${d.name}` : `A website preview for ${d.name}`,
    body: `${hello}\n\n${who}\n\n${offer}\n\n${askOf(Boolean(d.conceptUrl))}\n\n${first}`,
  };
}

/** Whether the sender's own words already say they make websites. */
const SAYS_TRADE = /\bweb ?sites?\b/i;

/** The one question a first email ends on: small enough to answer in a line. */
export const askOf = (hasPreview: boolean) =>
  hasPreview ? "Would you take a look and tell me what you think?" : "Would you like me to make one?";

/** Required on every first-contact email: who sent it, where they are, and how to stop. */
export const footer = (sender: string, address: string, more: readonly (string | undefined)[] = []) =>
  `\n\n--\n${[sender, ...more.map((one) => one?.trim()).filter(Boolean), address].join("\n")}\nNot interested? Reply “no thanks” and I won't write again.`;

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
