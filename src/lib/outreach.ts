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

/** A short first email that says who is writing, what they offer, and asks one thing. Used when Claude is not connected. */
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
  const who = `${intro}My name is ${d.senderName}, and I build websites for local businesses and nonprofits.${d.about?.trim() ? ` ${d.about.trim()}` : ""}`;
  const offer = d.conceptUrl
    ? `I put together a preview of what a new home page for ${d.name} could look like:\n\n${d.conceptUrl}\n\nIt is only a preview, not a finished site, simply an idea of what a new one could look like. If you like the direction, I would build the real thing with you.`
    : d.websiteStatus === "none"
      ? `I could not find a website for ${d.name}. I would be glad to put together a free preview of one, simply an idea of what it could look like, so you can see it before deciding anything.`
      : `I would be glad to put together a free preview of a new home page for ${d.name}, simply an idea of what it could look like, so you can see it before deciding anything.`;
  return {
    subject: `A new home page for ${d.name}`,
    body: `${hello}\n\n${who}\n\n${offer}\n\nIs this something you would be interested in?\n\n${first}`,
  };
}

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
