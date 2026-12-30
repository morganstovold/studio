import { day, money } from "./format.ts";
import { eachMonth, freeTime, isIntro, type PlanKey, PLANS, priceOf, standard, type Terms } from "./plans.ts";

/** Fields that fill themselves in. A template writes them as {{client}}. */
export const FIELDS = {
  client: "Client name",
  "client address": "Client address",
  "client contact": "Client contact",
  studio: "Studio name",
  "studio address": "Studio address",
  "studio email": "Studio email",
  plan: "Plan name",
  "plan includes": "What the plan covers",
  pages: "Page limit",
  "setup price": "Setup price",
  "monthly price": "Price each month",
  "plan price": "Plan price, and how often",
  "first term": "First term",
  renews: "How it renews",
  "introductory offer": "Introductory offer, when there is one",
  date: "Today's date",
  version: "Version",
} as const;
export type FieldName = keyof typeof FIELDS;
export type Values = Readonly<Record<FieldName, string>>;
/** Fields that may be empty. An empty one leaves nothing behind, not even its line. */
const OPTIONAL: ReadonlySet<FieldName> = new Set(["introductory offer"]);

/**
 * The paragraph an introductory offer adds to section 2. It is the only place that says the free months need no
 * card and can be left at any time, so an agreement for such an offer must carry it.
 */
const introOffer = (t: Terms) =>
  `Introductory offer. The first ${freeTime(t)} of the plan are free, and the usual setup fee of ${money(PLANS[t.plan].setup)} is waived. The Client gives no payment details for this time, and the Studio begins building once this agreement is signed. For each free month the Studio sends an invoice that shows the plan price and a discount of the same amount, so nothing is owed. During the free time the Client may end this agreement at any time, without notice and without owing anything, by telling the Studio in writing or by ending the free time on its private page. The plan continues afterwards only if the Client chooses to continue by adding a payment method on its private page. If the Client does not, this agreement ends when the free time ends, the Studio may take the website down, and nothing is owed. If the Client continues, the plan price is charged from the end of the free time, the first term starts on the day of that first payment, and the rest of this section applies from then.`;

export interface Party {
  readonly studio: string;
  readonly studioAddress: string;
  readonly studioEmail: string;
  readonly client: string;
  readonly clientAddress: string;
  readonly clientContact: string;
  readonly version: string;
}

/** Takes the price agreed with this client, or a plan name for its standard price. */
export function valuesFor(p: Party, agreed: Terms | PlanKey, now = Date.now()): Values {
  const t = typeof agreed === "string" ? standard(agreed) : agreed;
  const plan = PLANS[t.plan];
  return {
    client: p.client,
    "client address": p.clientAddress,
    "client contact": p.clientContact,
    studio: p.studio,
    "studio address": p.studioAddress,
    "studio email": p.studioEmail,
    plan: plan.label,
    "plan includes": plan.includes,
    pages: String(plan.pages),
    "setup price": isIntro(t) ? `${money(0)}, the usual ${money(plan.setup)} being waived` : money(t.setup),
    "monthly price": money(eachMonth(t)),
    "plan price": priceOf(t),
    "first term": t.yearly ? "one year" : "three months",
    renews: t.yearly ? "year to year" : "month to month",
    "introductory offer": isIntro(t) ? introOffer(t) : "",
    date: day(now),
    version: p.version,
  };
}

const isField = (name: string): name is FieldName => Object.hasOwn(FIELDS, name);

export interface Piece {
  readonly text: string;
  /** Set when this piece came from a field: filled in, waiting for a value, or not a field we know. */
  readonly field?: "filled" | "missing" | "unknown";
  readonly name?: string;
}

/** The agreement cut into plain text and fields, so a preview can show which parts filled themselves in. */
export function agreementPieces(template: string, values: Values): Piece[] {
  // Set when an optional field came out empty: the line break after it goes too.
  let dropped = false;
  return template.split(/(\{\{[^{}]*\}\})/).flatMap((part): Piece[] => {
    const text = dropped ? part.replace(/^\n/, "") : part;
    dropped = false;
    const raw = /^\{\{\s*([^{}]*?)\s*\}\}$/.exec(text)?.[1];
    if (raw === undefined) return text ? [{ text }] : [];
    const name = raw.toLowerCase().replace(/[\s_]+/g, " ");
    if (!isField(name)) return [{ text, field: "unknown", name: raw }];
    const value = values[name].trim();
    if (!value && OPTIONAL.has(name)) {
      dropped = true;
      return [];
    }
    return [value ? { text: value, field: "filled", name } : { text: `[${FIELDS[name]}]`, field: "missing", name }];
  });
}

export function fillAgreement(template: string, values: Values) {
  const pieces = agreementPieces(template, values);
  const names = (field: Piece["field"]) => [...new Set(pieces.filter((p) => p.field === field).map((p) => p.name!))];
  return { text: pieces.map((p) => p.text).join(""), missing: names("missing"), unknown: names("unknown") };
}

/** True when the prices Stripe will charge are no longer written by the template. */
export const pricesTyped = (template: string) =>
  !/\{\{\s*setup[\s_]+price\s*\}\}/i.test(template) || !/\{\{\s*(monthly|plan)[\s_]+price\s*\}\}/i.test(template);

/** True when the template has a place for the introductory offer's own paragraph. */
export const introTyped = (template: string) => !/\{\{\s*introductory[\s_]+offer\s*\}\}/i.test(template);

/** The agreement by line, marking the sections a signer must not miss so the page can set them in bold. */
export function agreementLines(body: string): { text: string; strong: boolean }[] {
  let strong = false;
  return body.split("\n").map((text) => {
    if (/^\d+\. /.test(text)) strong = /^\d+\. (No guarantees|Limits on liability)\s*$/.test(text);
    else if (/^(Studio contact|Version):/.test(text)) strong = false;
    return { text, strong };
  });
}

export interface Template {
  readonly body: string;
  readonly version: string;
  readonly savedAt: number | null;
}

/**
 * The wording every agreement starts from. Edits made in the app are saved on top of this and raise the version.
 */
export const STARTER: Template = {
  version: "2026-12 draft 10",
  savedAt: null,
  body: `WEBSITE SERVICE AGREEMENT

This agreement is between {{studio}} (“Studio”), {{studio address}}, and {{client}} (“Client”). It starts on the day the Client signs it.

The short version
We build and look after your website for a setup fee and a flat plan price. You own your name, domain, words and photos. We keep the design and code, and you can take a copy when you leave, free after two years. After the first term you can leave with 30 days’ notice. If we ever stop, you get a refund for unused time. This summary is for convenience. The sections below are the agreement.

1. What the Studio provides
The Studio will design, build, host and look after a website for the Client on the {{plan}} plan. The plan covers: {{plan includes}}. It also covers hosting, security updates and small changes as described in section 3. A photo gallery or showcase that the Studio keeps up to date through change requests can be part of the design on any plan. A blog, or a gallery the Client updates itself, is part of the Managed plan only.
The Studio begins building once this agreement is signed and the first payment is made. The Client will see the website and approve it before it goes live. Two rounds of revisions before launch are included. Further rounds are larger work under section 3. If the Client does not reply within 14 days of being asked to approve the website, and after a reminder, it counts as approved and the Studio may launch it.
The Studio needs the Client’s content and answers to do this. If the Client does not reply to a request for 30 days, the Studio may launch with what it has or pause the build, and the plan continues.

2. Price and payment
Setup is {{setup price}}, paid once. The setup fee pays for design and build work, and it is not refunded once that work has begun. The plan is {{plan price}}, charged automatically in advance through Stripe. Prices do not include sales tax or similar taxes. If any apply, the Client pays them.
{{introductory offer}}
The first term is {{first term}}. After that the agreement continues {{renews}}. The first term starts on the day of the first plan payment. The setup price is discounted in exchange for the Client’s commitment to the first term. So if the Client ends the agreement or stops paying during the first term, the remaining payments for that term are still owed. They are not owed if the Client ends the agreement under section 15 because the Studio broke it and did not fix the problem, or if the Studio ends it without cause. If the Client closes its business, the Studio will not charge the remaining payments.
After the first term, the Studio may change the plan price by giving 30 days’ written notice. The new price starts with the first paid period that begins after those 30 days. If the Client gives notice to end the agreement before the new price starts, it never pays the new price.
If a payment is more than 15 days late, the Studio may pause changes. If it is more than 30 days late, the Studio may pause the website after giving 7 days’ written notice. The Studio keeps a paused website and its content for 60 days. After that it may delete them, and it will warn the Client before deleting. The Client covers bank and card fees from a payment it reverses, and the Studio’s reasonable costs of collecting what is owed.
Payments already made are not refunded, except as section 15 says.

3. Small changes and larger work
Small changes are included without a limit on the number of requests. A small change is one the Studio can finish in under an hour: an edit to existing text, photos, hours, staff, prices, sponsors or events, or a short addition in the existing style, within the plan’s limit of {{pages}} pages. The Studio reasonably decides whether a request is a small change. It handles one request at a time, in order, and aims to finish each one within two business days. This is a target, not a guarantee.
A redesign, a rebrand, new features, new pages that need new design, large content moves, connections to other systems and pages beyond the limit are larger work. Anything that is not a small change is larger work. The Studio will quote a price first and will start only after the Client accepts the quote in writing. An accepted quote becomes part of this agreement.

4. What is not included
Unless the plan above or an accepted quote says otherwise, this agreement does not include email accounts, domain registration and renewal fees, search ranking work, advertising, writing new content beyond editing what the Client supplies, photography, or fees charged by outside services. The domain is registered in the Client’s name and the Client pays for it. If the Studio registers a domain for the Client, it still belongs to the Client. Advertising, if the Client wants it, is covered by separate advertising terms.
If the Client accepts a quote for a photo shoot, the Studio arranges an independent photographer it has chosen and agrees the day with the Client. The finished photos are delivered to the Client’s private page. Once the quote is paid, the photos belong to the Client, who may use them anywhere, and the Studio obtains the photographer’s signed release to make that so. The photographer and the Studio may show the photos in their own portfolios unless the Client asks otherwise before the shoot. The Client arranges access to its premises and the permission of its staff and of anyone else who will be photographed, as section 5 says. A shoot may be moved or cancelled without charge with 48 hours’ notice. With less notice, half the quoted price is owed. If the photos do not cover what was agreed, the Studio will arrange for them to be corrected or reshot.

5. The Client’s content
The Client confirms that it has the right to use everything it supplies, including text, logos and photos. It confirms that it has permission from the people shown in photos, including photos taken at a shoot the Studio arranged for it, and from a parent or guardian where a child is shown. The Client gives the Studio permission to use this content to build, host and show the website.
The Client is responsible for the accuracy of what the website says about it, including its services, prices, licences, credentials, testimonials, programs, finances, fundraising and tax status, and for checking these before the website goes live. The Client is responsible for following the advertising, licensing and professional rules that apply to its own work.

6. Payments and donations
The Studio does not collect, hold or process payments or donations made to the Client. They go directly to the Client’s own account with its payment or donation provider. The Client is responsible for the receipts, registrations and rules that apply to them.

7. Accessibility
The Studio builds toward the Web Content Accessibility Guidelines (WCAG) 2.2, level AA, and runs automated checks before launch. No one can guarantee that a website meets every legal requirement or works with every assistive tool, and this section is not a promise that the website complies with any law. The Studio is not responsible for accessibility problems caused by content the Client adds or by outside services. The Client will pass on any accessibility complaint promptly, and the Studio will look into it.

8. Use of AI
The Studio uses AI tools to help write, design and build. A person reviews the work before it is published. Work made with AI tools may not be protected by copyright in the way other work is, so the Studio does not promise that the website’s design or text is exclusive to the Client.

9. Ownership
The Client owns its name, domain, text, logos, photos and the form messages the website receives.
The Studio owns the design and code of the website at all times, including any design shown to the Client before this agreement. They may not be copied or given to anyone else to build from. While this agreement is active and payments are up to date, the Client has a licence to use the website.
If the agreement ends, the Client keeps its content. The Client may also buy a copy of the website for $750, if it has paid everything it owes and asks within 30 days after the agreement ends. The copy is the website’s pages, styles, scripts and the Client’s content as they stand on that day, delivered as files. It comes with a lasting licence to use and change that copy for the Client’s own website. The copy is provided as is, without hosting, form handling, support or updates. Stock photos, fonts and outside services are included only where their own terms allow it. Otherwise the Client arranges its own. The $750 fee is waived if the Client has been a paying client for 24 months or more, if the Studio ends this agreement without cause during the first term, or if the Client ends it under section 15 because the Studio broke it. The Studio keeps its reusable tools and starter code, and the Client may go on using any that are part of the copy.
The Studio may show the website in its portfolio and place a small credit in the website’s footer. The Client may ask for the credit to be removed.

10. Privacy
The Client is responsible for the website’s privacy policy and any cookie notice the law requires. The Studio may supply a starting draft, which is not legal advice.
The Client will not use the website’s forms to ask for health details, payment card numbers, Social Security or other government ID numbers, or passwords.
The Studio keeps form messages only to deliver them and to report on the website. It will not sell them. It may delete a form message 60 days after delivering it, and it will delete those it still holds within 60 days after this agreement ends. If the Studio learns that someone has accessed this information without permission, it will tell the Client without unreasonable delay.

11. Outside services
The website depends on services run by others, such as Cloudflare, Stripe, Google and the Client’s payment or donation provider. The Studio is not responsible for their outages, mistakes or price changes.

12. No guarantees
The website and the Studio’s services are provided as is. To the extent the law allows, the Studio makes no other promises, express or implied, including any implied promise that the website is fit for a particular purpose. The Studio does not promise that the website will always be available or free of errors, or that it will bring any search ranking, enquiries, sales or donations. If something the Studio built does not work as it should, the Client’s remedy is that the Studio fixes it.

13. Limits on liability
Neither side is liable to the other for lost profits, lost sales, lost donations or other indirect losses. The Studio’s total liability under this agreement is limited to the fees the Client paid in the 12 months before the claim. These limits do not apply to fees the Client owes under this agreement or to the Client’s responsibilities under section 14. They do not apply where the law does not allow them.

14. Responsibility for claims by others
The Client will cover the Studio’s reasonable costs, including reasonable attorney’s fees, from claims by others caused by content the Client supplied, the Client’s instructions, its business, products or services, its fundraising, or its failure to follow laws that apply to it.
The Studio will cover the Client’s reasonable costs, including reasonable attorney’s fees, from claims that original work created by the Studio copies someone else’s work, subject to the limit in section 13. This does not cover material supplied by the Client or by others, such as stock photos, fonts and outside services.

15. Ending the agreement
The Client may end this agreement at the end of the first term, or at any time after it, by giving 30 days’ written notice. Notice given 30 days or more before the first term ends takes effect when it ends. Otherwise the agreement ends at the close of the paid period in which those 30 days run out, and nothing is refunded for that period.
Cancelling on the billing page counts as written notice on that day, and so does an email.
The Studio may end this agreement at any time with 30 days’ written notice. It then refunds the unused part of the time already paid for.
Either side may end it sooner if the other breaks it and does not fix the problem within 15 days of being told. If the Client ends it for that reason, the Studio refunds the unused part of the time already paid for.
When the agreement ends, the Studio will help move the domain and hand over the Client’s content.

16. General
California law applies. Any court case about this agreement will be brought in Solano County, California, in small claims court where the claim qualifies.
The Studio is an independent contractor, not the Client’s employee, partner or agent. The Studio may transfer this agreement to a person or company that takes over its business, and will tell the Client if it does.
Email counts as writing. Notices go to the Studio at {{studio email}} and to the Client at the email address it signed with or last gave the Studio.
Apart from a price change under section 2, changes to this agreement must be in writing and accepted by both sides. This document, the plan and any accepted quotes are the whole agreement. If one part cannot be enforced, the rest still applies. Sections 9, 10, 12, 13, 14 and 16, and any payment still owed, continue after the agreement ends.

17. Signing
By typing a name and accepting, the signer agrees to sign electronically and confirms that they have authority to sign for the Client, including any approval its owners or board require.

Studio contact: {{studio email}}
Version: {{version}}`,
};
