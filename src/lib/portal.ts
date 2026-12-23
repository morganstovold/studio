/** Where a client stands with us, which decides what their private page shows. */
export type Stage = "declined" | "waiting" | "design" | "price" | "agreement" | "payment" | "building" | "live";

export interface Standing {
  /** A design is shared with them and its link still works. */
  readonly prototype: boolean;
  /** They have said the design looks good. */
  readonly approved: boolean;
  /** An agreement is waiting for their signature. */
  readonly sent: boolean;
  readonly signed: boolean;
  readonly paying: boolean;
  readonly sites: readonly { readonly status: string }[];
  /** They said no, and nothing has reopened it since. */
  readonly declined?: boolean;
}

/** The furthest point a client has reached. A paying client stays a client even when a new agreement is sent. */
export function stageOf(s: Standing): Stage {
  if (s.sites.some((site) => site.status === "live")) return "live";
  if (s.paying) return "building";
  if (s.signed) return "payment";
  // A no only counts before they have signed. After that it is a conversation, not a button.
  if (s.declined) return "declined";
  if (s.sent) return "agreement";
  if (s.sites.length > 0) return "building";
  if (s.prototype) return s.approved ? "price" : "design";
  return "waiting";
}

/** The road from a first design to a live site, in the order it happens. Agreement always comes before payment. */
export const ROAD = [
  { key: "design", label: "Design", about: "A first design of your new site, made from your current one." },
  {
    key: "price",
    label: "Plan and price",
    about: "What your site includes and what it costs, gone over with you in person.",
  },
  { key: "agreement", label: "Agreement", about: "A short agreement in plain words. You sign by typing your name." },
  { key: "payment", label: "Payment", about: "You start your plan with a card, through Stripe." },
  { key: "building", label: "Build", about: "We build the full site and you check it before anyone sees it." },
  { key: "live", label: "Launch", about: "Your site goes live at your own address." },
] as const;

/** How many steps of the road are behind them. At "live" every step is. */
export const stepsDone = (stage: Stage): number =>
  stage === "waiting" || stage === "declined"
    ? 0
    : stage === "live"
      ? ROAD.length
      : ROAD.findIndex((step) => step.key === stage);

/** What the top of their page says: where they are, and what happens next. */
export const HEADLINE: Record<Stage, { readonly title: string; readonly next: string }> = {
  declined: {
    title: "Understood, and thank you for looking",
    next: "Nothing is owed and nothing more will be sent. If things change, write any time.",
  },
  waiting: {
    title: "We are preparing something for you",
    next: "When there is a design to look at, it appears on this page.",
  },
  design: {
    title: "A first design of your new website",
    next: "Look it over, then tell us what you would change. Nothing is final and nothing is owed.",
  },
  price: {
    title: "Glad you like it. Next, your plan and price",
    next: "Here is what your site would include. We go over it together before anything is signed.",
  },
  agreement: {
    title: "Your agreement is ready to sign",
    next: "Read it below and sign by typing your name. Payment comes after, never before.",
  },
  payment: {
    title: "One step left: start your plan",
    next: "Your agreement is signed. Once your plan starts, we begin building.",
  },
  building: {
    title: "We are building your site",
    next: "You will see it here before anyone else does. Send us anything you want on it.",
  },
  live: {
    title: "Your site is live",
    next: "Ask for a change any time. Small changes are part of your plan.",
  },
};

/** Things a client can say they are interested in when they approve a design. Asking costs nothing and sets no price. */
export const WANTS = [
  { key: "pages", label: "More pages", about: "Separate pages for services, about, contact and so on" },
  { key: "blog", label: "News or a blog", about: "A place to post updates yourself. Part of the Managed plan" },
  { key: "gallery", label: "A photo gallery", about: "More of your own photos, in one place. Can be part of any plan" },
  { key: "form", label: "A contact form", about: "Messages from the site sent to your email" },
  {
    key: "editing",
    label: "Editing it myself",
    about: "Add posts and photos without asking us. Part of the Managed plan",
  },
] as const;
export type Want = (typeof WANTS)[number]["key"];
export const isWant = (value: string): value is Want => WANTS.some((want) => want.key === value);

/** The stages at which a client can still say no with one press. */
export const canDecline = (stage: Stage) => stage === "design" || stage === "price" || stage === "agreement";

/** Where a client points `www` when their site goes on their own domain. Every site answers behind this one name. */
export const SITES_TARGET = "sites.morgannstovold.com";
