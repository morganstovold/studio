/** Where a client stands with us, which decides what their private page shows. */
export type Stage = "declined" | "waiting" | "design" | "price" | "agreement" | "payment" | "building" | "live";

export interface Standing {
  /** There is something for them to look at: the site built for them has a preview. */
  readonly preview: boolean;
  /** They have said the site looks right. */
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
  if (s.preview) return s.approved ? "price" : "design";
  return "waiting";
}

/** The road from a first look at their new site to a live one, in the order it happens. Agreement always comes before payment. */
export const ROAD = [
  {
    key: "design",
    label: "Your new site",
    about: "Your new site, built from your current one, for you to look through.",
  },
  {
    key: "price",
    label: "Plan and price",
    about: "What your site includes and what it costs, gone over with you in person.",
  },
  { key: "agreement", label: "Agreement", about: "A short agreement in plain words. You sign by typing your name." },
  { key: "payment", label: "Payment", about: "You start your plan with a card, through Stripe." },
  { key: "building", label: "Finishing", about: "We make your changes and get your site ready for your address." },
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
    next: "When your new site is ready to look at, it appears on this page.",
  },
  design: {
    title: "Your new site is ready to look at",
    next: "Open it below, look through it, then tell us what you would change. Nothing is final and nothing is owed.",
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
    title: "Next: start your plan",
    next: "Your agreement is signed. Once your plan starts, we finish your site and put it on your address.",
  },
  building: {
    title: "We are finishing your site",
    next: "Look through it below and send us anything to change. Then we put it on your own address.",
  },
  live: {
    title: "Your site is live",
    next: "Ask for a change any time. Small changes are part of your plan.",
  },
};

/** Things a client can say they are interested in when they say the site looks right. Asking costs nothing and sets no price. */
export const WANTS = [
  { key: "blog", label: "News or a blog", about: "A place to post updates yourself. Part of the Managed plan" },
  { key: "gallery", label: "A photo gallery", about: "More of your own photos, in one place. Can be part of any plan" },
  { key: "form", label: "Messages by email", about: "A copy of every message sent through your site, in your inbox" },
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

/**
 * Where to click at the companies most small businesses keep their domain with. Menu names drift, so each step
 * names the words to look for instead of promising an exact path. `match` is tested against the domain's nameservers.
 */
export interface DnsGuide {
  readonly id: string;
  readonly name: string;
  readonly match: RegExp;
  /** Their sign-in page. */
  readonly signIn: string;
  /** Adding the www record. */
  readonly record: readonly string[];
  /** Sending the bare domain to www. */
  readonly forward: readonly string[];
}

export const DNS_GUIDES: readonly DnsGuide[] = [
  {
    id: "godaddy",
    name: "GoDaddy",
    match: /domaincontrol\.com$/,
    signIn: "https://dcc.godaddy.com/control/portfolio",
    record: [
      "Sign in and open your domain list (Domain Portfolio). Click your domain, then DNS.",
      "If a record named www is already there, click its pencil and change it. If not, click Add New Record.",
      "Type: CNAME. Name: www. Value: the value below. Leave TTL as it is. Save.",
    ],
    forward: [
      "On the same DNS page, open the Forwarding tab (or scroll to Forwarding) and click Add Forwarding next to Domain.",
      "Forward to the https address below. Choose Permanent (301) and Forward only. Save.",
    ],
  },
  {
    id: "namecheap",
    name: "Namecheap",
    match: /registrar-servers\.com$/,
    signIn: "https://ap.www.namecheap.com/domains/list/",
    record: [
      "Sign in, open Domain List, and click Manage beside your domain. Open the Advanced DNS tab.",
      "Under Host Records, delete any record whose Host is www (often a parking page or a URL Redirect).",
      "Click Add New Record. Type: CNAME Record. Host: www. Value: the value below. Click the green tick.",
    ],
    forward: [
      "Still on Advanced DNS, click Add New Record and choose URL Redirect Record.",
      "Host: @. Value: the https address below. Choose Permanent (301). Click the green tick.",
      "If another record with Host @ is in the way (a parking page), delete it.",
    ],
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    match: /\.ns\.cloudflare\.com$/,
    signIn: "https://dash.cloudflare.com/",
    record: [
      "Sign in, click your domain, then DNS, then Records. Click Add record (or Edit on an existing www record).",
      "Type: CNAME. Name: www. Target: the value below.",
      "Important: switch Proxy status off, so the cloud is grey and it says DNS only. Save.",
    ],
    forward: [
      "Add one more record: Type A, Name @, IPv4 address 192.0.2.1, Proxy status on (orange cloud). Save. It is a placeholder that lets Cloudflare answer for the bare domain.",
      "Open Rules, then Redirect Rules, and create a rule. Many accounts offer a template called Redirect from root to WWW: choose it and deploy.",
      "Without the template: when Hostname equals your domain, redirect to the https address below, Dynamic, keeping the path, status 301.",
    ],
  },
  {
    id: "squarespace",
    name: "Squarespace Domains (formerly Google Domains)",
    match: /(googledomains\.com|squarespacedns\.com)$/,
    signIn: "https://account.squarespace.com/domains",
    record: [
      "Sign in, open Domains, and click your domain. Open DNS, then DNS Settings.",
      "Under Custom records, click Add record. If Squarespace Defaults lists a www record, remove that default first.",
      "Host: www. Type: CNAME. Data: the value below. Save.",
    ],
    forward: [
      "On the domain's page, look for Website or Domain Forwarding and add a forwarding rule.",
      "Forward the domain itself (leave the subdomain empty or use @) to the https address below. Choose Permanent (301) and keep SSL on.",
    ],
  },
  {
    id: "networksolutions",
    name: "Network Solutions",
    match: /worldnic\.com$/,
    signIn: "https://www.networksolutions.com/my-account/login",
    record: [
      "Sign in, open Domains, and click your domain. Open Advanced Tools, then Manage beside Advanced DNS Records.",
      "Edit the www row under Host Aliases (CNAME Records), or add one.",
      "Alias: www. Choose Other Host and enter the value below. Save, then confirm.",
    ],
    forward: [
      "Back on the domain's page, look for Web Forwarding (sometimes under Advanced Tools).",
      "Forward your domain to the https address below. Choose a standard or permanent (301) forward. Save.",
    ],
  },
  {
    id: "ionos",
    name: "IONOS",
    match: /ui-dns\.(com|de|org|biz)$/,
    signIn: "https://my.ionos.com/domains",
    record: [
      "Sign in and open Domains & SSL. Click the gear beside your domain and choose DNS.",
      "Click Add record and choose CNAME. If a www record exists, edit it instead.",
      "Host name: www. Points to: the value below. Save.",
    ],
    forward: [
      "Go back to the domain, click the gear, and choose Adjust Destination, then Forward Domain.",
      "Enter the https address below, choose HTTP redirect, Permanent (301). Save.",
    ],
  },
  {
    id: "bluehost",
    name: "Bluehost",
    match: /bluehost\.com$/,
    signIn: "https://www.bluehost.com/my-account/domain-center/list",
    record: [
      "Sign in and open Domains. Click your domain (or Settings beside it), then open Advanced Tools and Manage beside Advanced DNS Records.",
      "Edit the www record, or click Add Record.",
      "Type: CNAME. Refers to: www. Alias to (or Points to): the value below. Save.",
    ],
    forward: [
      "On the domain's page, look for Redirects or Domain Forwarding.",
      "Redirect your domain to the https address below. Choose Permanent (301). Save.",
    ],
  },
];

/** For anywhere else. */
export const DNS_GENERIC: Omit<DnsGuide, "match" | "signIn"> = {
  id: "other",
  name: "another company",
  record: [
    "Sign in where you pay for the domain each year and find its DNS settings (also called DNS records, zone editor or advanced DNS).",
    "If a record named www already exists, change it. If not, add a record.",
    "Type: CNAME. Name or host: www. Value, target or points to: the value below. Leave any proxy option on that record off. Save.",
  ],
  forward: [
    "In the same account, find domain forwarding (also called a redirect or web forwarding).",
    "Forward your domain to the https address below. Choose permanent (301) if it asks.",
  ],
};

export const guideFor = (nameservers: readonly string[]) =>
  DNS_GUIDES.find((guide) => nameservers.some((ns) => guide.match.test(ns)));

/** What each kind of problem is called, for you and for the client, and whose move it is. */
export const CAUSES = {
  domain: {
    label: "Domain not resolving",
    yours: false,
    client:
      "Your domain itself has stopped working. It may have expired or been moved. Check with the company you pay for it, or reply to us and we will look with you.",
  },
  dns: {
    label: "DNS record changed",
    yours: false,
    client:
      "A setting at your domain company changed, so your address no longer points at your site. The two records it needs are on the Domain tab. We can fix it with you on a call.",
  },
  proxy: {
    label: "Proxy switched on",
    yours: false,
    client:
      "A proxy or forwarding option was switched on over your www record at your domain company. Turning it off brings the site back.",
  },
  certificate: {
    label: "Certificate",
    yours: true,
    client:
      "The secure certificate for your address needs renewing on our side. We are on it; there is nothing for you to do.",
  },
  hosting: {
    label: "Hosting",
    yours: true,
    client: "There is a problem on our side where your site is hosted. We are on it; there is nothing for you to do.",
  },
  cloudflare: {
    label: "Cloudflare outage",
    yours: true,
    client:
      "The network that hosts your site is having a wider outage. Your site returns by itself when it is over; there is nothing for you to do.",
  },
  forward: {
    label: "Bare domain not forwarding",
    yours: false,
    client:
      "Your site is up at its www address, but the address without www no longer sends visitors there. The forwarding setting is on the Domain tab.",
  },
} as const;
