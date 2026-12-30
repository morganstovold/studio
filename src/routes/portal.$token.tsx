import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Images,
  PenLine,
  Receipt,
  RefreshCw,
} from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { z } from "zod";

import { AdsNotice, AdsSteps } from "~/components/adsteps.tsx";
import { SignIn, Whose } from "~/components/content.tsx";
import {
  Button,
  ButtonLink,
  Checkbox,
  Confirm,
  cx,
  Empty,
  Field,
  Input,
  Pick,
  problemText,
  Segmented,
  Skeleton,
  TabPanel,
  Tabs,
  Tag,
  Textarea,
  TextButton,
  useAct,
  VisitorsLoading,
} from "~/components/ui.tsx";
import { agreementLines } from "~/lib/agreement.ts";
import { day, money } from "~/lib/format.ts";
import { dueToday, freeTime, isIntro, isPlan, PLANS, standard, type Terms } from "~/lib/plans.ts";
import {
  canDecline,
  HEADLINE,
  ROAD,
  CAUSES,
  DNS_GENERIC,
  DNS_GUIDES,
  SITES_TARGET,
  type Stage,
  stepsDone,
  type Want,
  WANTS,
} from "~/lib/portal.ts";
import {
  acceptQuote,
  approveDesign,
  checkDomain,
  confirmContinue,
  confirmPayment,
  continuePlan,
  declineDeal,
  endFreeMonths,
  getPortal,
  payPlan,
  manageBilling,
  requestChange,
  signAgreement,
  siteVisitors,
} from "~/server/portal.ts";

export const Route = createFileRoute("/portal/$token")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  validateSearch: z.object({
    paid: z.number().optional(),
    /** Back from Stripe's page for the advertising payment. */
    adpaid: z.number().optional().catch(undefined),
    /** Back from Stripe's page for adding a card to continue after the free months. */
    continued: z.string().optional().catch(undefined),
    tab: z.enum(["overview", "visitors", "changes", "billing", "ads", "domain"]).optional().catch(undefined),
  }),
  component: PortalPage,
});

/** The page once it is open. Before sign-in the server sends only whose page it is. */
type Portal = Extract<Awaited<ReturnType<typeof getPortal>>, { locked: false }>;

/** Inside a folded row a card drops its own box and title: the row already has both. */
const Folded = createContext(false);

function Card({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  const folded = useContext(Folded);
  if (folded)
    return (
      <div>
        {aside && <div className="mb-3 flex justify-end">{aside}</div>}
        {children}
      </div>
    );
  return (
    <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One quiet row that opens: everything that is not the next thing to do. */
function Fold({
  icon,
  label,
  note,
  children,
}: {
  icon: ReactNode;
  label: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="group border-b border-line last:border-0">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-5 py-3 text-sm [&::-webkit-details-marker]:hidden [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted">
        {icon}
        <span className="min-w-0 flex-1 font-medium">{label}</span>
        {note && <span className="text-xs text-muted">{note}</span>}
        <ChevronDown className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-5 pt-1 pb-5">
        <Folded value>{children}</Folded>
      </div>
    </details>
  );
}

const CHANGE_STATUS: Record<string, string> = { new: "Received", working: "In progress", done: "Done" };
const SITE_STATUS: Record<string, string> = {
  planning: "Being planned",
  building: "Being built",
  review: "Ready for you to check",
  live: "Live",
  paused: "Paused",
};

function PortalPage() {
  const { token } = Route.useParams();
  const { paid, adpaid, continued } = Route.useSearch();
  const q = useQuery({
    queryKey: ["portal", token],
    queryFn: () => getPortal({ data: { token } }),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || data.locked) return false;
      // Back from Stripe, keep looking until the page shows what was done there.
      return (paid && !data.paying) || (continued && data.introEndsAt) ? 3000 : false;
    },
  });
  const paying = q.data && !q.data.locked ? q.data.paying : undefined;
  const refetch = q.refetch;
  // Back from paying: ask Stripe once, so the page does not depend on Stripe's own message reaching us.
  useEffect(() => {
    if (!paid || paying !== false) return;
    void confirmPayment({ data: { token } }).then(
      () => refetch(),
      () => undefined,
    );
  }, [paid, paying, token, refetch]);
  // Back from adding a card: carry the plan on now, so the page does not wait for Stripe's own message.
  useEffect(() => {
    if (!continued) return;
    void confirmContinue({ data: { token, session: continued } }).then(
      () => refetch(),
      () => undefined,
    );
  }, [continued, token, refetch]);
  if (q.isError) return <Empty title="This page is not available">{problemText(q.error)}</Empty>;
  if (!q.data) return <PortalLoading />;
  if (q.data.locked) return <SignIn token={token} name={q.data.name} studio={q.data.studio} />;
  const p = q.data;
  const signed = p.agreements.find((a) => a.status === "signed");
  const waiting = p.agreements.find((a) => a.status === "sent");
  const client = p.stage === "building" || p.stage === "live";
  const head = HEADLINE[p.stage];
  if (p.stage === "live") return <Dashboard token={token} p={p} paid={!!paid} adpaid={!!adpaid} />;
  const open = p.changes.filter((c) => c.status !== "done").length;
  const owed = p.invoices.filter((i) => i.status !== "paid").length;
  const done = stepsDone(p.stage);
  // What they are shown is their real site, as soon as it has a preview.
  const built = p.sites.find((site) => site.preview && site.status !== "paused")?.preview;
  return (
    <div className="portal min-h-dvh bg-sunken">
      <main className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <p className="font-serif text-lg">{p.studio}</p>
          <Whose token={token} me={p.me}>
            Private page for {p.name}
          </Whose>
        </div>
        <header className="pt-8 pb-6 sm:pt-12">
          {p.stage !== "declined" && (
            <p className="text-sm text-muted">
              {done < ROAD.length ? `Step ${done + 1} of ${ROAD.length}` : "Every step is done"}
            </p>
          )}
          <h1 className="mt-1 font-serif text-3xl leading-tight text-balance sm:text-4xl">{head.title}</h1>
          <p className="mt-3 leading-relaxed text-ink-2">{head.next}</p>
          {p.stage !== "declined" && <Road stage={p.stage} />}
        </header>
        <div className="space-y-4">
          {paid && (
            <p className="flex items-center gap-2 rounded-xl bg-green-bg px-4 py-3 text-sm text-green-fg">
              <Check className="size-4" />
              {p.paying ? "Thank you. Your plan is active." : "Thank you. We are confirming your payment with Stripe."}
            </p>
          )}
          {p.note && (
            <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-6">
              <p className="font-serif text-lg leading-relaxed whitespace-pre-line">{p.note}</p>
              <p className="mt-3 text-sm text-muted">{p.sender}</p>
            </section>
          )}
          {p.stage === "price" && <Plan terms={p.offer} sender={p.sender} wants={p.approved?.wants ?? null} />}
          {waiting && <Plan terms={agreed(waiting)} sender={p.sender} wants={null} />}
          {waiting && <Sign key={waiting.id} token={token} agreement={waiting} name={p.name} />}
          <BillingNotice token={token} p={p} />
          <FreeMonths token={token} p={p} />
          {signed && !p.paying && !paid && !p.billing && (
            <Pay token={token} agreed={agreed(signed)} canPay={p.canPay} />
          )}
          {p.sites
            .filter((site) => site.domain && site.status !== "paused")
            .map((site) => (
              <Domain
                key={site.id}
                token={token}
                siteId={site.id}
                domain={site.domain!}
                sender={p.sender}
                kept={site.health}
              />
            ))}
          {built && <Built url={built} client={client} />}
          <Writing token={token} p={p} />
          <Shoots token={token} p={p} />
          {p.stage === "design" && <Approve token={token} sender={p.sender} />}
          {p.quotes.map((x) => (
            <Quote key={x.id} token={token} quote={x} />
          ))}

          <section
            aria-label="Everything else"
            className="overflow-hidden rounded-2xl bg-raised shadow-card empty:hidden"
          >
            {p.sites
              .filter((site) => !site.preview)
              .map((site) => (
                <Site key={site.id} site={site} />
              ))}
            {(client || built) && p.stage !== "declined" && (
              <Fold
                icon={<PenLine />}
                label={client ? "Ask for a change" : "Ask a question or request a change"}
                note={open > 0 && `${open} in progress`}
              >
                <Ask token={token} client={client} sender={p.sender} />
                {p.changes.length > 0 && (
                  <ul className="mt-5 divide-y divide-line border-t border-line">
                    {p.changes.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
                        <span className="min-w-0 flex-1">
                          {c.title}
                          <span className="block text-xs text-muted">{day(c.createdAt)}</span>
                        </span>
                        <Tag tone={c.status === "done" ? "green" : c.status === "working" ? "amber" : "blue"}>
                          {CHANGE_STATUS[c.status] ?? c.status}
                        </Tag>
                      </li>
                    ))}
                  </ul>
                )}
              </Fold>
            )}
            {p.invoices.length > 0 && (
              <Fold icon={<Receipt />} label="Invoices" note={owed > 0 ? `${owed} open` : "All paid"}>
                <ul className="divide-y divide-line">
                  {p.invoices.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="flex-1">
                        {i.url ? (
                          <a className="underline underline-offset-2" href={i.url} target="_blank" rel="noreferrer">
                            {i.number ?? "Invoice"}
                          </a>
                        ) : (
                          (i.number ?? "Invoice")
                        )}
                        <span className="block text-xs text-muted">{day(i.createdAt)}</span>
                      </span>
                      <Owed invoice={i} />
                      <Tag tone={i.status === "paid" ? "green" : "amber"}>{i.status === "paid" ? "Paid" : "Open"}</Tag>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
            {signed && (
              <Fold
                icon={<FileText />}
                label="Your signed agreement"
                note={signed.signedAt ? `Signed ${day(signed.signedAt)}` : undefined}
              >
                <p className="text-sm text-muted">Signed by {signed.signerName}</p>
                <p className="mt-2 text-sm">
                  <a href={`/portal/${token}/agreement/${signed.id}`} className="underline underline-offset-2">
                    Download your signed copy
                  </a>
                </p>
                <div className="mt-3 text-sm leading-relaxed whitespace-pre-wrap">
                  <AgreementText body={signed.body} />
                </div>
              </Fold>
            )}
          </section>
          {p.ads && (
            <AdsSteps token={token} ads={p.ads} name={p.name} sender={p.sender} canPay={p.canPay} returned={!!adpaid} />
          )}
          {canDecline(p.stage) && <Decline token={token} sender={p.sender} />}
        </div>
        <Contact name={p.sender} contact={p.contact} />
      </main>
    </div>
  );
}

/** The way in to the photos from their shoots, once an album has been shared with them. */
function Shoots({ token, p }: { token: string; p: Portal }) {
  if (!p.albums) return null;
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-raised p-5 shadow-card sm:p-6">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">Photos from your {p.albums === 1 ? "shoot" : "shoots"}</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-2">
          Every photo at full size. They are yours: look through them and download any, or all of them at once.
        </p>
      </div>
      <Link
        to="/portal/$token/photos"
        params={{ token }}
        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-2"
      >
        <Images className="size-4" />
        Open your photos
      </Link>
    </section>
  );
}

/** The way in to their blog, photos, events and sponsors, for a site that has them. */
function Writing({ token, p }: { token: string; p: Portal }) {
  if (!p.content) return null;
  const { posts, albums, events, sponsors } = p.content;
  const said = (parts: (string | false)[]) => {
    const words = parts.filter((part): part is string => !!part);
    return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "");
  };
  const does = [
    posts && "write a post",
    albums && (posts ? "add photos" : "add an album"),
    events && "add an event",
    sponsors && "add a sponsor",
    "see who changed what",
  ];
  const sentence = said(does);
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-raised p-5 shadow-card sm:p-6">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">
          Your {said([posts && "blog", albums && "photos", events && "events", sponsors && "sponsors"])}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-2">
          {sentence.charAt(0).toUpperCase() + sentence.slice(1)}. What you publish is on your site at once.
        </p>
      </div>
      <Link
        to="/portal/$token/content"
        params={{ token }}
        className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-2"
      >
        <PenLine className="size-4" />
        {p.me.role === "link" ? "Sign in to edit" : "Open the editor"}
      </Link>
    </section>
  );
}

/** A payment that failed or a plan that ended, said plainly, with the one place it is fixed. */
/** While their free months run: when they end, and the two things they can do about it. */
function FreeMonths({ token, p }: { token: string; p: Portal }) {
  const [ending, setEnding] = useState(false);
  const go = useAct(() => continuePlan({ data: { token } }), { after: ({ url }) => location.assign(url) });
  const end = useAct(() => endFreeMonths({ data: { token } }), {
    done: "Your free months have ended",
  });
  const signed = p.agreements.find((a) => a.status === "signed");
  const t = signed ? agreed(signed) : null;
  if (p.firstChargeAt)
    return (
      <Card title="Your plan continues">
        <p className="leading-relaxed text-ink-2">
          Your card is saved and nothing has been charged. Your free months run until{" "}
          <span className="font-medium text-ink">{day(p.firstChargeAt)}</span>
          {t
            ? `, and the first payment of ${money(t.price)} is taken that day`
            : ", and the first payment is taken that day"}
          .
        </p>
      </Card>
    );
  if (!p.introEndsAt) return null;
  return (
    <Card title="Your free months">
      <p className="leading-relaxed text-ink-2">
        Your plan is free until <span className="font-medium text-ink">{day(p.introEndsAt)}</span>. To keep your website
        after that, add a card. Nothing is charged before that day
        {t ? `, and then it is ${money(t.price)} a month` : ""}. If you do nothing, your plan simply ends then and you
        owe nothing.
      </p>
      {p.canPay ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button look="primary" className="h-10! px-4!" busy={go.isPending} onClick={() => go.mutate(undefined)}>
            Continue with my plan
            <ArrowRight />
          </Button>
          <Button look="ghost" busy={end.isPending} onClick={() => setEnding(true)}>
            End my free months now
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">The owner of this account can continue the plan or end it.</p>
      )}
      <Confirm
        open={ending}
        onClose={() => setEnding(false)}
        title="End your free months now?"
        text={`Your plan ends today and nothing is owed. ${p.sender} will take your website down. Your name, domain, words and photos stay yours.`}
        action="End my free months"
        onConfirm={() => {
          setEnding(false);
          end.mutate(undefined);
        }}
      />
    </Card>
  );
}

/** What an invoice came to, with the full price struck through when a discount took some or all of it off. */
function Owed({ invoice: i }: { invoice: { cents: number; fullCents: number | null } }) {
  return (
    <span className="tabular-nums">
      {i.fullCents !== null && i.fullCents > i.cents && (
        <>
          <span className="sr-only">Full price </span>
          <s className="mr-2 text-muted">{money(i.fullCents)}</s>
          <span className="sr-only">, after the discount </span>
        </>
      )}
      {money(i.cents)}
    </span>
  );
}

function BillingNotice({ token, p }: { token: string; p: Portal }) {
  const open = useAct(() => manageBilling({ data: { token } }), {
    after: ({ url }) => {
      window.location.href = url;
    },
  });
  if (!p.billing) return null;
  return (
    <section role="alert" className="rounded-2xl bg-amber-bg px-5 py-4 text-sm leading-relaxed text-amber-fg">
      <p className="font-semibold">
        {p.billing === "late" ? "Your last payment did not go through" : "Your plan has ended"}
      </p>
      <p className="mt-1">
        {p.billing === "late"
          ? "This is usually an expired card. Your site stays up while it is sorted out."
          : `If that was not what you meant, reply to ${p.sender} and we will put it right.`}
      </p>
      {p.billing === "late" && p.canManageBilling && (
        <div className="mt-3">
          <Button disabled={open.isPending} onClick={() => open.mutate(undefined)}>
            Update your card
          </Button>
        </div>
      )}
    </section>
  );
}

/** Their real site, built and waiting at its preview address. It cannot be framed, so it opens in its own tab. */
function Built({ url, client }: { url: string; client: boolean }) {
  return (
    <Card title={client ? "Your site, as it stands today" : "Your new website"}>
      <p className="text-sm leading-relaxed text-ink-2">
        {client
          ? "This is the full site at a private address. Look through every page, on your phone too, and tell us anything to change before it goes live."
          : "Every page is built and working at a private address that search engines cannot see. Look through it on your phone and your computer."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ButtonLink look="primary" newTab href={url} icon={<ExternalLink />}>
          Open your site
        </ButtonLink>
        <span className="truncate text-xs text-muted">{new URL(url).hostname}</span>
      </div>
    </Card>
  );
}

// ── After launch: the page becomes the client's own dashboard ─────────────────────────────────────

/** The page's own shape while it loads: header, headline, a card, a list. */
function PortalLoading() {
  return (
    <div className="portal min-h-dvh bg-sunken">
      <output className="mx-auto block max-w-3xl px-4 py-6 sm:py-10" aria-label="Loading your page">
        <span className="flex justify-between">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-40" />
        </span>
        <span className="block pt-10 pb-6 sm:pt-14">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="mt-3 h-9 w-2/3" />
          <Skeleton className="mt-4 h-4 w-1/2" />
        </span>
        <span className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((tile) => (
            <Skeleton key={tile} className="h-20 rounded-2xl" />
          ))}
        </span>
        <Skeleton className="mt-4 h-40 rounded-2xl" />
        <Skeleton className="mt-4 h-24 rounded-2xl" />
      </output>
    </div>
  );
}

const DASH = [
  ["overview", "Overview"],
  ["visitors", "Visitors"],
  ["changes", "Changes"],
  ["billing", "Billing"],
  ["ads", "Advertising"],
  ["domain", "Domain"],
] as const;
type Dash = (typeof DASH)[number][0];

const Tile = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="rounded-2xl bg-raised p-4 shadow-card">
    <p className="text-xs text-muted">{label}</p>
    <div className="mt-1 font-serif text-2xl tabular-nums">{children}</div>
  </div>
);

function Dashboard({ token, p, paid, adpaid }: { token: string; p: Portal; paid: boolean; adpaid: boolean }) {
  const asked: Dash = Route.useSearch().tab ?? "overview";
  // Billing is the owners' business: an editor who follows a link to it lands on the overview. Advertising shows
  // only once it has been set up for them.
  const tab: Dash = (asked === "billing" && p.me.role === "editor") || (asked === "ads" && !p.ads) ? "overview" : asked;
  const navigate = Route.useNavigate();
  const go = (next: Dash) => void navigate({ search: { tab: next }, replace: true });
  const site = p.sites.find((one) => one.status === "live" && one.domain) ?? p.sites[0];
  const domain = site?.domain ?? null;
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const seen = useQuery({
    queryKey: ["portal-visitors", token, site?.id, days],
    queryFn: () => siteVisitors({ data: { token, siteId: site!.id, days: Number(days) } }),
    enabled: !!domain,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const total = (key: "views" | "visits") => seen.data?.byDay.reduce((sum, day) => sum + day[key], 0) ?? 0;
  const open = p.changes.filter((c) => c.status !== "done");
  const owed = p.invoices.filter((i) => i.status !== "paid").length;
  const signed = p.agreements.find((a) => a.status === "signed");
  const waiting = p.agreements.find((a) => a.status === "sent");
  const terms = signed ? agreed(signed) : null;
  const billing = useAct(() => manageBilling({ data: { token } }), {
    after: ({ url }) => {
      window.location.href = url;
    },
  });
  const now = p.incidents.find((one) => !one.endedAt);
  const past = p.incidents.filter((one) => one.endedAt);
  const count = (n: number | undefined) =>
    seen.isError ? "n/a" : n === undefined ? <Skeleton className="mt-1.5 h-7 w-12" /> : n.toLocaleString();
  return (
    <div className="portal min-h-dvh bg-sunken">
      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <p className="font-serif text-lg">{p.studio}</p>
          <Whose token={token} me={p.me}>
            {p.name}
          </Whose>
        </div>
        <header className="flex flex-wrap items-end justify-between gap-4 pt-8 pb-6 sm:pt-12">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm text-muted">
              <span
                className={cx(
                  "size-2 rounded-full",
                  now ? (now.severity === "down" ? "bg-red-fg" : "bg-amber-fg") : "bg-green-fg",
                )}
                aria-hidden
              />
              {now
                ? now.severity === "down"
                  ? "Your site is not answering right now"
                  : "Your site is live, with one thing to look at"
                : "Your site is live"}
            </p>
            <h1 className="mt-1 truncate font-serif text-3xl leading-tight sm:text-4xl">
              {domain ? `www.${domain}` : (site?.name ?? p.name)}
            </h1>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => go("changes")} icon={<PenLine />}>
              Ask for a change
            </Button>
            {domain && (
              <ButtonLink newTab look="primary" href={`https://www.${domain}`} icon={<ExternalLink />}>
                Visit your site
              </ButtonLink>
            )}
          </div>
        </header>
        <div className="mb-5 empty:hidden">
          <Writing token={token} p={p} />
          <Shoots token={token} p={p} />
        </div>
        <Tabs
          label="Sections"
          value={tab}
          onPick={go}
          tabs={DASH.filter(
            ([name]) => (name !== "billing" || p.me.role !== "editor") && (name !== "ads" || !!p.ads),
          ).map(([name, label]) => ({
            value: name,
            label: (
              <>
                {label}
                {name === "changes" && open.length > 0 && (
                  <span className="ml-1.5 rounded-md bg-hover px-1.5 text-xs tabular-nums">{open.length}</span>
                )}
              </>
            ),
          }))}
        >
          <div className="space-y-4 pt-6">
            {now && (
              <section
                className={cx(
                  "rounded-2xl px-5 py-4 text-sm leading-relaxed",
                  now.severity === "down" ? "bg-red-bg text-red-fg" : "bg-amber-bg text-amber-fg",
                )}
              >
                <p className="font-semibold">
                  {now.severity === "down" ? "Your site is not answering right now" : "Something needs a look"}
                </p>
                <p className="mt-1">{CAUSES[now.cause].client}</p>
                <p className="mt-1 text-xs opacity-80">
                  We noticed {day(now.startedAt).replace(/^Today$/, "today")}. This page updates by itself when it is
                  over.
                </p>
              </section>
            )}
            <BillingNotice token={token} p={p} />
            <FreeMonths token={token} p={p} />
            {paid && (
              <p className="flex items-center gap-2 rounded-xl bg-green-bg px-4 py-3 text-sm text-green-fg">
                <Check className="size-4" />
                {p.paying
                  ? "Thank you. Your plan is active."
                  : "Thank you. We are confirming your payment with Stripe."}
              </p>
            )}
            {waiting && <Plan terms={agreed(waiting)} sender={p.sender} wants={null} />}
            {waiting && <Sign key={waiting.id} token={token} agreement={waiting} name={p.name} />}
            {signed && !p.paying && !paid && !p.billing && (
              <Pay token={token} agreed={agreed(signed)} canPay={p.canPay} />
            )}

            {p.ads && tab !== "ads" && <AdsNotice ads={p.ads} sender={p.sender} onOpen={() => go("ads")} />}
            {p.ads && (
              <TabPanel value="ads">
                <AdsSteps
                  token={token}
                  ads={p.ads}
                  name={p.name}
                  sender={p.sender}
                  canPay={p.canPay}
                  returned={adpaid}
                />
              </TabPanel>
            )}
            <TabPanel value="overview" className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Tile label={`Visits, ${days} days`}>{count(seen.data && total("visits"))}</Tile>
                <Tile label={`Page views, ${days} days`}>{count(seen.data && total("views"))}</Tile>
                <Tile label="Open requests">{open.length}</Tile>
                <Tile label="Last updated">
                  {p.updates[0]?.at ? day(p.updates[0].at) : site ? day(site.updatedAt) : "—"}
                </Tile>
              </div>
              {p.note && (
                <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-6">
                  <p className="font-serif text-lg leading-relaxed whitespace-pre-line">{p.note}</p>
                  <p className="mt-3 text-sm text-muted">{p.sender}</p>
                </section>
              )}
              {p.quotes.map((x) => (
                <Quote key={x.id} token={token} quote={x} />
              ))}
              {open.length > 0 && (
                <Card
                  title="Changes in progress"
                  aside={
                    <TextButton tone="ink" line className="text-sm" onClick={() => go("changes")}>
                      See all
                    </TextButton>
                  }
                >
                  <Requests list={open} />
                </Card>
              )}
              <Card
                title="Status"
                aside={
                  <Tag tone={now ? (now.severity === "down" ? "red" : "amber") : "green"}>
                    {now ? (now.severity === "down" ? "Down" : "Needs a look") : "No problems"}
                  </Tag>
                }
              >
                <p className="text-sm leading-relaxed text-ink-2">
                  {now
                    ? CAUSES[now.cause].client
                    : "We check your site and your domain every few minutes. If anything goes wrong it shows here, with what it is and whether you need to do anything."}
                </p>
                {past.length > 0 && (
                  <ul className="mt-4 divide-y divide-line border-t border-line">
                    {past.slice(0, 5).map((one) => (
                      <li key={one.id} className="flex items-center gap-3 py-2.5 text-sm">
                        <Check className="size-4 shrink-0 text-green-fg" />
                        <span className="flex-1">
                          {one.severity === "down" ? "Site was not answering" : "A setting needed a look"}: fixed
                        </span>
                        <span className="text-muted">{day(one.startedAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Recent updates to your site">
                {p.updates.length === 0 ? (
                  <p className="text-sm leading-relaxed text-muted">
                    Each time we publish a change to your site, it is listed here.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {p.updates.map((u) => (
                      <li key={u.id} className="flex items-center gap-3 py-2.5 text-sm">
                        <Check className="size-4 shrink-0 text-green-fg" />
                        <span className="flex-1">Site published</span>
                        {u.pages != null && <span className="text-muted">{u.pages} pages</span>}
                        <span className="w-24 text-right text-muted">{u.at ? day(u.at) : ""}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </TabPanel>

            <TabPanel value="visitors">
              <Card
                title="Who visited your site"
                aside={
                  <Segmented
                    label="Period"
                    value={days}
                    onPick={setDays}
                    options={[
                      { value: "7", label: "7 days" },
                      { value: "30", label: "30 days" },
                      { value: "90", label: "90 days" },
                    ]}
                  />
                }
              >
                {seen.isError ? (
                  <p className="text-sm leading-relaxed text-muted">
                    Visitor numbers are not available right now. Nothing is wrong with your site.
                  </p>
                ) : !seen.data ? (
                  <VisitorsLoading />
                ) : (
                  <VisitorChart data={seen.data} />
                )}
              </Card>
            </TabPanel>

            <TabPanel value="changes" className="space-y-4">
              <Ask token={token} client sender={p.sender} />
              {p.changes.length > 0 && (
                <Card title="Your requests">
                  <Requests list={p.changes} />
                </Card>
              )}
            </TabPanel>

            <TabPanel value="billing" className="space-y-4">
              <Card title="Your plan">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="font-serif text-2xl">
                      {terms ? `${PLANS[terms.plan].label} plan` : "Managed website"}
                    </p>
                    {terms && (
                      <p className="mt-1 text-sm text-muted">
                        {money(terms.price)} a {terms.yearly ? "year" : "month"}. Hosting, security updates and small
                        changes included.
                      </p>
                    )}
                  </div>
                  {p.canManageBilling && (
                    <Button busy={billing.isPending} onClick={() => billing.mutate(undefined)} icon={<ExternalLink />}>
                      Manage billing
                    </Button>
                  )}
                </div>
                <p className="mt-4 text-sm leading-relaxed text-muted">
                  {p.canManageBilling
                    ? "Change your card, see past payments or cancel on Stripe's own page. Card details never touch this page."
                    : `To change how you pay, reply to ${p.sender}.`}
                </p>
              </Card>
              <Card
                title="Invoices"
                aside={
                  p.invoices.length > 0 && (
                    <Tag tone={owed ? "amber" : "green"}>{owed ? `${owed} open` : "All paid"}</Tag>
                  )
                }
              >
                {p.invoices.length === 0 ? (
                  <p className="text-sm text-muted">
                    Invoices for extra work appear here. Your plan's payments are on Stripe's page.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {p.invoices.map((i) => (
                      <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
                        <span className="flex-1">
                          {i.url ? (
                            <a className="underline underline-offset-2" href={i.url} target="_blank" rel="noreferrer">
                              {i.number ?? "Invoice"}
                            </a>
                          ) : (
                            (i.number ?? "Invoice")
                          )}
                          <span className="block text-xs text-muted">{day(i.createdAt)}</span>
                        </span>
                        <Owed invoice={i} />
                        <Tag tone={i.status === "paid" ? "green" : "amber"}>
                          {i.status === "paid" ? "Paid" : "Open"}
                        </Tag>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              {signed && (
                <section className="overflow-hidden rounded-2xl bg-raised shadow-card">
                  <Fold
                    icon={<FileText />}
                    label="Your signed agreement"
                    note={signed.signedAt ? `Signed ${day(signed.signedAt)}` : undefined}
                  >
                    <p className="text-sm text-muted">Signed by {signed.signerName}</p>
                    <p className="mt-2 text-sm">
                      <a href={`/portal/${token}/agreement/${signed.id}`} className="underline underline-offset-2">
                        Download your signed copy
                      </a>
                    </p>
                    <div className="mt-3 text-sm leading-relaxed whitespace-pre-wrap">
                      <AgreementText body={signed.body} />
                    </div>
                  </Fold>
                </section>
              )}
            </TabPanel>

            <TabPanel value="domain">
              {site && domain ? (
                <DomainHealth token={token} siteId={site.id} domain={domain} sender={p.sender} kept={site.health} />
              ) : (
                <Card title="Your domain">
                  <p className="text-sm text-muted">Your site does not have its own domain yet.</p>
                </Card>
              )}
            </TabPanel>
          </div>
        </Tabs>
        <Contact name={p.sender} contact={p.contact} />
      </main>
    </div>
  );
}

function Requests({ list }: { list: Portal["changes"] }) {
  return (
    <ul className="divide-y divide-line">
      {list.map((c) => (
        <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
          <span className="min-w-0 flex-1">
            {c.title}
            <span className="block text-xs text-muted">{day(c.createdAt)}</span>
          </span>
          <Tag tone={c.status === "done" ? "green" : c.status === "working" ? "amber" : "blue"}>
            {CHANGE_STATUS[c.status] ?? c.status}
          </Tag>
        </li>
      ))}
    </ul>
  );
}

type Seen = Awaited<ReturnType<typeof siteVisitors>>;
type Health = Portal["sites"][number]["health"];

/** 2026-12-23 as Dec 23. */
const short = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function VisitorChart({ data }: { data: Seen }) {
  const sum = (key: "views" | "visits") => data.byDay.reduce((n, d) => n + d[key], 0);
  const most = Math.max(1, ...data.byDay.map((d) => d.views));
  const list = (title: string, rows: Seen["byPage"], blank: string) => (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="mt-2 divide-y divide-line text-sm">
        {rows.map((row) => (
          <li key={row.key} className="flex justify-between gap-3 py-1.5">
            <span className="truncate">{row.key || blank}</span>
            <span className="text-muted tabular-nums">{row.views.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  if (data.byDay.length === 0)
    return (
      <p className="text-sm text-muted">Nobody has visited in that time yet. New sites take a few weeks to be found.</p>
    );
  return (
    <>
      <p className="text-sm text-ink-2">
        <span className="font-medium text-ink">{sum("visits").toLocaleString()} visits</span> and{" "}
        <span className="font-medium text-ink">{sum("views").toLocaleString()} page views</span>. People only, counted
        without cookies.
      </p>
      <div className="mt-4 flex h-32 items-end gap-px">
        <span className="sr-only">Page views by day.</span>
        {data.byDay.map((d) => (
          <div
            key={d.key}
            title={`${short(d.key)}: ${d.views} page views, ${d.visits} visits`}
            className="max-w-10 min-w-1 flex-1 rounded-t-sm bg-ink/80 hover:bg-ink"
            style={{ height: `${Math.max(2, (d.views / most) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>{short(data.byDay[0]!.key)}</span>
        {data.byDay.length > 1 && <span>{short(data.byDay.at(-1)!.key)}</span>}
      </div>
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        {list("Most viewed pages", data.byPage, "/")}
        {list("Where visitors came from", data.byReferer, "Typed in, or unknown")}
      </div>
    </>
  );
}

/** A live client's view of their domain: whether each part still holds, and what the records should be. */
function DomainHealth({
  token,
  siteId,
  domain,
  sender,
  kept,
}: {
  token: string;
  siteId: string;
  domain: string;
  sender: string;
  kept: Health;
}) {
  const q = useQuery({
    queryKey: ["domain", token, siteId],
    queryFn: () => checkDomain({ data: { token, siteId } }),
    initialData: kept ?? undefined,
    initialDataUpdatedAt: kept?.at,
    staleTime: 5 * 60_000,
  });
  const d = q.data;
  const line = (ok: boolean | undefined, text: string) => (
    <li className="flex items-center gap-3 py-2.5 text-sm">
      <span
        className={cx(
          "grid size-5 shrink-0 place-items-center rounded-full",
          ok ? "bg-green-bg text-green-fg" : ok === false ? "bg-amber-bg text-amber-fg" : "bg-hover text-muted",
        )}
      >
        {ok ? <Check className="size-3" /> : ok === false ? "!" : null}
      </span>
      {text}
    </li>
  );
  const healthy = !!d?.up && d.forwards && d.record === "right";
  return (
    <>
      <Card
        title={d ? (healthy ? "Your domain is connected" : "Your domain needs a look") : "Checking your domain"}
        aside={
          <Button icon={<RefreshCw />} busy={q.isFetching} onClick={() => void q.refetch()}>
            Check now
          </Button>
        }
      >
        <ul className="divide-y divide-line">
          {line(d && d.record === "right", `www.${domain} points at your site`)}
          {line(d?.up, "Your site answers there with a secure connection")}
          {line(d?.forwards, `${domain} without www sends visitors to www`)}
        </ul>
        {d && !healthy && (
          <p className="mt-3 rounded-lg bg-amber-bg px-3 py-2 text-sm leading-relaxed text-amber-fg">
            Something changed at your domain company. Check the two records below, or reply to {sender} and we will sort
            it out.
          </p>
        )}
        {q.isError && <p className="mt-3 text-sm text-red-fg">{problemText(q.error)}</p>}
      </Card>
      <Card title="Your domain's records">
        <p className="mb-3 text-sm leading-relaxed text-muted">
          These two settings at your domain company keep the site connected. You do not need to touch them. Your email
          is separate and is not affected.
        </p>
        <div className="rounded-lg border border-line px-3">
          <Value label="CNAME www">{SITES_TARGET}</Value>
          <Value label="Forward">{`https://www.${domain}`}</Value>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Moving to a different domain company, renewing, or want a different domain? Tell {sender} first and the site
          stays up through the change.
        </p>
      </Card>
    </>
  );
}

/** Where they are on the way to a live site: one bar, with the name of the step they are on. */
function Road({ stage }: { stage: Stage }) {
  const done = stepsDone(stage);
  return (
    <ol aria-label="Where things stand" className="mt-6 flex gap-1.5">
      {ROAD.map((step, at) => (
        <li key={step.key} className="min-w-0 flex-1" aria-current={at === done && "step"}>
          <span
            aria-hidden
            className={cx("block h-1 rounded-full", at < done ? "bg-ink" : at === done ? "bg-brass" : "bg-line-2")}
          />
          <span
            className={cx(
              "mt-2 block truncate text-xs",
              at === done ? "font-medium text-ink" : "text-muted max-sm:sr-only",
            )}
          >
            {step.label}
            {at < done && <span className="sr-only"> (done)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What their site includes and what it costs. Without a price yet, it says a person is coming with one. */
function Plan({ terms: t, sender, wants }: { terms: Terms | null; sender: string; wants: string | null }) {
  return (
    <Card title="Your plan and price">
      {t ? (
        <>
          <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <p className="text-sm font-medium text-muted">{PLANS[t.plan].label} plan</p>
              <ul className="mt-3 space-y-2 leading-relaxed text-ink-2">
                {[
                  PLANS[t.plan].includes,
                  "Hosting and security updates",
                  "Small changes whenever you ask, with no limit",
                ].map((line) => (
                  <li key={line} className="flex gap-2.5">
                    <Check className="mt-1 size-4 shrink-0 text-brass" />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
            <div className="sm:border-l sm:border-line-2 sm:pl-6 sm:text-right">
              <p className="font-serif text-4xl tabular-nums">{money(t.price)}</p>
              <p className="text-sm text-muted">a {t.yearly ? "year" : "month"}</p>
              <p className="mt-3 text-sm text-ink-2">
                {t.setup > 0 ? `${money(t.setup)} setup, paid once` : "No setup fee"}
              </p>
              {t.freeMonths > 0 && (
                <p className="text-sm text-ink-2">
                  First {t.freeMonths === 1 ? "month" : `${t.freeMonths} months`} free
                </p>
              )}
              {isIntro(t) && <p className="text-sm text-ink-2">No card needed to start</p>}
            </div>
          </div>
          <p className="mt-5 border-t border-line pt-4 text-sm leading-relaxed text-muted">
            This price was set for you, and it can change if what you need does. Talk it over with {sender} before you
            sign anything.
          </p>
        </>
      ) : (
        <p className="leading-relaxed text-ink-2">
          {sender} is putting together a plan and a price for you and will be in touch to go over it. Nothing is owed
          and nothing is signed until you have talked.
        </p>
      )}
      {wants && <p className="mt-4 text-sm text-ink-2">You asked about: {wants.toLowerCase()}.</p>}
    </Card>
  );
}

/** One press to say the design is right, with room to say what else they would like. It commits them to nothing. */
const Progress = ({ ok, almost }: { ok?: boolean; almost?: boolean }) => (
  <Tag tone={ok ? "green" : almost ? "blue" : "gray"}>{ok ? "Done" : almost ? "Almost" : "Waiting"}</Tag>
);

/** One line of a DNS record, with a button that copies it exactly. */
function Value({ label, children }: { label: string; children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 border-b border-line py-2 text-sm last:border-0">
      <span className="text-muted">{label}</span>
      <code className="min-w-0 font-mono text-[0.8125rem] break-all">{children}</code>
      <button
        type="button"
        className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-ink-2 hover:bg-line"
        onClick={() =>
          void navigator.clipboard.writeText(children).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/**
 * Putting the site on the client's own domain. Their DNS stays where it is, so their email is not touched: they
 * add one record for www and turn on forwarding for the address without www. The check reads only public DNS.
 */
function Steps({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-ink-2">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

function Domain({
  token,
  siteId,
  domain,
  sender,
  kept,
}: {
  token: string;
  siteId: string;
  domain: string;
  sender: string;
  kept: Health;
}) {
  const q = useQuery({
    queryKey: ["domain", token, siteId],
    queryFn: () => checkDomain({ data: { token, siteId } }),
    initialData: kept ?? undefined,
    initialDataUpdatedAt: kept?.at,
    // Keeps looking by itself until everything is in place: new records take a few minutes to show.
    refetchInterval: (query) => (query.state.data?.up && query.state.data.forwards ? false : 30_000),
  });
  // The company is read from the domain itself. The client can say otherwise.
  const [chosen, setChosen] = useState<string>();
  const d = q.data;
  const done = !!d?.up && d.forwards;
  const id = chosen ?? d?.provider ?? "other";
  const guide = DNS_GUIDES.find((one) => one.id === id);
  const steps = guide ?? DNS_GENERIC;
  return (
    <Card
      title={done ? `${domain} is connected` : "Connect your domain"}
      aside={
        <Button icon={<RefreshCw />} busy={q.isFetching} onClick={() => void q.refetch()}>
          Check now
        </Button>
      }
    >
      {!d && !q.isError ? (
        <output className="block space-y-3" aria-label={`Checking ${domain}`}>
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
          <Skeleton className="h-24 rounded-lg" />
        </output>
      ) : done ? (
        <p className="leading-relaxed text-ink-2">
          Your new site answers at www.{domain}, and {domain} sends visitors there. There is nothing more to do.
        </p>
      ) : d && !d.ready ? (
        <p className="leading-relaxed text-ink-2">
          We are getting your site ready for {domain}. There is nothing for you to do yet: this page will show two short
          steps as soon as it is. If it still says this tomorrow, reply to {sender}.
        </p>
      ) : (
        <>
          <p className="leading-relaxed text-ink-2">
            Two small changes at the company that manages {domain}. Your email is not affected: nothing else is changed.
            It takes about five minutes. If you would rather not do this yourself, reply to {sender} and we will do it
            together on a call.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">
              {d?.provider && !chosen ? "It looks like your domain is managed at" : "My domain is managed at"}
            </span>
            <span className="w-64 max-w-full">
              <Pick
                plain
                label="The company that manages your domain"
                value={id}
                onPick={setChosen}
                options={[
                  ...DNS_GUIDES.map((one) => ({ value: one.id, label: one.name })),
                  { value: "other", label: "Somewhere else, or not sure" },
                ]}
              />
            </span>
            {guide && (
              <a href={guide.signIn} target="_blank" rel="noreferrer" className="text-accent underline">
                Sign in to {guide.name.split(" (")[0]}
              </a>
            )}
          </div>
          <div className="mt-5 space-y-6">
            <div>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium">1. Point www at your new site</h3>
                <Progress ok={d?.up} almost={d?.record === "right"} />
              </div>
              <Steps steps={steps.record} />
              <div className="mt-3 rounded-lg border border-line px-3">
                <Value label="Type">CNAME</Value>
                <Value label="Name">www</Value>
                <Value label="Value">{SITES_TARGET}</Value>
              </div>
              {(d?.record === "other" || d?.hidden || (d?.record === "right" && !d.up)) && (
                <p className="mt-2 rounded-lg bg-amber-bg px-3 py-2 text-sm leading-relaxed text-amber-fg">
                  {d.record === "other"
                    ? `Right now www.${domain} points at ${d.pointsAt}. Change that record to the value above instead of adding a second one.`
                    : d.hidden
                      ? `www.${domain} is set, but something is switched on over it${id === "cloudflare" ? ": the proxy. Edit the record and set Proxy status to DNS only (grey cloud)" : ", such as a proxy or forwarding option. Turn that off for the www record"}.`
                      : "The record is right. The secure certificate is being made, which takes a few minutes. This page keeps checking."}
                </p>
              )}
            </div>
            <div>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium">2. Send {domain} to www</h3>
                <Progress ok={d?.forwards} />
              </div>
              <Steps steps={steps.forward} />
              <div className="mt-3 rounded-lg border border-line px-3">
                <Value label="Forward">{domain}</Value>
                <Value label="To">{`https://www.${domain}`}</Value>
              </div>
            </div>
          </div>
          <p className="mt-5 text-sm leading-relaxed text-muted">
            Menus change, so a name may differ a little from what you see. Stuck on a step? Reply to {sender} with a
            screenshot and we will tell you what to click.
          </p>
          {q.isError && <p className="mt-4 text-sm text-red-fg">{problemText(q.error)}</p>}
        </>
      )}
    </Card>
  );
}

function Approve({ token, sender }: { token: string; sender: string }) {
  const [wants, setWants] = useState<readonly Want[]>([]);
  const approve = useAct(() => approveDesign({ data: { token, wants: [...wants] } }), {
    done: "Thank you. We will be in touch about your plan.",
  });
  return (
    <Card title="Happy with your new site?">
      <p className="leading-relaxed text-ink-2">
        If it looks right, say so and {sender} will go over the plan and the price with you. It does not commit you to
        anything. If something is off, tell us below and we will rework it first.
      </p>
      <fieldset className="mt-5">
        <legend className="text-sm font-medium">Anything else you would want? Optional.</legend>
        <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {WANTS.map((want) => {
            const on = wants.includes(want.key);
            return (
              <label key={want.key} className="flex cursor-pointer items-start gap-2.5 text-sm">
                <span className="mt-0.5 flex">
                  <Checkbox
                    label={want.label}
                    on={on}
                    onChange={() => setWants(on ? wants.filter((key) => key !== want.key) : [...wants, want.key])}
                  />
                </span>
                <span>
                  {want.label}
                  <span className="block text-xs leading-relaxed text-muted">{want.about}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-6">
        <Button
          look="primary"
          className="h-10! px-5!"
          icon={<Check />}
          busy={approve.isPending}
          onClick={() => approve.mutate(undefined)}
        >
          It looks right
        </Button>
      </div>
    </Card>
  );
}

/** A quiet way out. Saying no should be as easy as saying yes, and it tells a person, not a system. */
function Decline({ token, sender }: { token: string; sender: string }) {
  const [reason, setReason] = useState("");
  const decline = useAct(() => declineDeal({ data: { token, reason } }), { done: "Thank you for telling us." });
  return (
    <details className="border-t border-line-2 px-1 pt-4 text-sm">
      <summary className="cursor-pointer text-muted hover:text-ink">Not the right fit, or not the right time?</summary>
      <form
        className="mt-4 max-w-xl space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          decline.mutate(undefined);
        }}
      >
        <p className="leading-relaxed text-ink-2">
          That is fine, and nothing is owed. If the price or anything in the agreement is the problem, say so here:{" "}
          {sender} would rather change it than lose you over it.
        </p>
        <Field label="What is in the way? Optional." error={decline.problem("reason")}>
          <Textarea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Button type="submit" busy={decline.isPending}>
          No thank you, not for now
        </Button>
      </form>
    </details>
  );
}

/** A person to talk to. Everything on this page can also be done by calling or writing. */
function Contact({ name, contact }: { name: string; contact: Portal["contact"] }) {
  return (
    <footer className="mt-10 text-center text-sm leading-relaxed text-muted">
      <p>
        Rather talk it through? {contact.phone || contact.email ? "Reach" : "Reply to any email from"} {name}
        {contact.phone && (
          <>
            {" at "}
            <a className="text-ink underline underline-offset-2" href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`}>
              {contact.phone}
            </a>
          </>
        )}
        {contact.email && (
          <>
            {contact.phone ? " or " : " at "}
            <a className="text-ink underline underline-offset-2" href={`mailto:${contact.email}`}>
              {contact.email}
            </a>
          </>
        )}
        .
      </p>
      <p className="mt-1">This page is private to you.</p>
    </footer>
  );
}

function Site({ site }: { site: Portal["sites"][number] }) {
  const live = site.status === "live";
  const body = (
    <>
      <Globe className="size-4 shrink-0 text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{site.domain ? `www.${site.domain}` : site.name}</span>
        <span className="block text-xs text-muted">
          {live
            ? `Up and looked after. Last updated ${day(site.updatedAt)}.`
            : site.status === "review"
              ? "Ready for you to look at, at the top of this page."
              : site.status === "paused"
                ? "Paused. Reply to any of our emails to bring it back."
                : "We are working on it. You will see it before it goes live."}
        </span>
      </span>
      <Tag tone={live ? "green" : site.status === "paused" ? "red" : "blue"}>
        {SITE_STATUS[site.status] ?? site.status}
      </Tag>
    </>
  );
  const row = "flex min-h-12 items-center gap-3 border-b border-line px-5 py-3 text-sm last:border-0";
  return live && site.domain ? (
    <a href={`https://www.${site.domain}`} target="_blank" rel="noreferrer" className={cx(row, "hover:bg-hover")}>
      {body}
    </a>
  ) : (
    <div className={row}>{body}</div>
  );
}

function Sign({
  token,
  agreement: a,
  name: company,
}: {
  token: string;
  agreement: Portal["agreements"][number];
  name: string;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [agree, setAgree] = useState(false);
  const terms = `I have read this agreement, I can sign for ${company}, and I agree that typing my name here counts as my signature.`;
  const sign = useAct(() => signAgreement({ data: { token, id: a.id, name, email, agree: true } }), {
    done: "Agreement signed. Thank you.",
  });
  return (
    <Card title={a.title}>
      {/* Keyboard users need to be able to scroll the text. */}
      <section
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        aria-label="Agreement text"
        className="max-h-96 overflow-y-auto rounded-xl border border-line-2 p-4 text-sm leading-relaxed whitespace-pre-wrap"
      >
        <AgreementText body={a.body} />
      </section>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        Take your time.{" "}
        <a href={`/portal/${token}/agreement/${a.id}`} className="text-ink underline underline-offset-2">
          Download a copy (PDF)
        </a>{" "}
        to print or go over with anyone you like. You can sign below, or sign the printed copy and send it back.
      </p>
      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          sign.mutate(undefined);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your full name" error={sign.problem("name")}>
            <Input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Your email" error={sign.problem("email")}>
            <Input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
        </div>
        <div className="flex items-start gap-2.5 text-sm leading-relaxed">
          <span className="mt-0.5">
            <Checkbox on={agree} onChange={setAgree} label={terms} />
          </span>
          {/* The checkbox has the same words as its name. Pressing them works too. */}
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
          <span aria-hidden onClick={() => setAgree((on) => !on)}>
            {terms}
          </span>
        </div>
        <Button type="submit" look="primary" busy={sign.isPending} disabled={!agree} className="h-10! px-4!">
          Sign agreement
        </Button>
      </form>
    </Card>
  );
}

/** The price an agreement carries. One sent before prices were kept has its plan's standard price. */
const agreed = (a: { plan: string; terms: Terms | null }) => a.terms ?? (isPlan(a.plan) ? standard(a.plan) : null);

function Pay({ token, agreed: t, canPay }: { token: string; agreed: Terms | null; canPay: boolean }) {
  const pay = useAct(() => payPlan({ data: { token } }), {
    // An introductory offer starts here and now, with no payment page to visit.
    done: ({ url }) => (url ? "Opening Stripe" : "Your free months have started"),
    after: ({ url }) => url && location.assign(url),
  });
  if (!t) return null;
  const first = t.freeMonths > 0 ? 0 : t.price;
  if (isIntro(t)) {
    const usual = PLANS[t.plan].setup;
    return (
      <Card title="Start your free months">
        <dl className="mb-4 space-y-1.5 text-ink-2">
          <div className="flex justify-between gap-4">
            <dt>{PLANS[t.plan].label} plan, first month</dt>
            <dd className="tabular-nums">{money(t.price)}</dd>
          </div>
          {usual > 0 && (
            <div className="flex justify-between gap-4">
              <dt>Setup, once</dt>
              <dd className="tabular-nums">{money(usual)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt>Introductory offer</dt>
            <dd className="tabular-nums">−{money(t.price + usual)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-line pt-1.5 font-semibold text-ink">
            <dt>Due today</dt>
            <dd className="tabular-nums">{money(0)}</dd>
          </div>
          <p className="text-sm leading-relaxed">
            No card is needed. Your first {freeTime(t)} are free, and each month you get an invoice that shows the price
            and the same amount taken off. You can leave at any time. After that the plan is {money(t.price)} a month,
            and only if you choose to continue.
          </p>
        </dl>
        {canPay ? (
          <Button look="primary" className="h-10! px-4!" busy={pay.isPending} onClick={() => pay.mutate(undefined)}>
            Start my free months
            <ArrowRight />
          </Button>
        ) : (
          <p className="text-sm text-muted">We will email you when your plan is ready to start.</p>
        )}
      </Card>
    );
  }
  return (
    <Card title="Start your plan">
      <dl className="mb-4 space-y-1.5 text-ink-2">
        <div className="flex justify-between gap-4">
          <dt>
            {PLANS[t.plan].label} plan, each {t.yearly ? "year" : "month"}
            {t.freeMonths > 0 && ` after ${t.freeMonths} free ${t.freeMonths === 1 ? "month" : "months"}`}
          </dt>
          <dd className="tabular-nums">{money(t.price)}</dd>
        </div>
        {t.setup > 0 && (
          <div className="flex justify-between gap-4">
            <dt>Setup, once</dt>
            <dd className="tabular-nums">{money(t.setup)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4 border-t border-line pt-1.5 font-semibold text-ink">
          <dt>Due today</dt>
          <dd className="tabular-nums">{money(dueToday(t))}</dd>
        </div>
        {first === 0 && <p className="text-sm">Your card is saved today and charged when the free time ends.</p>}
      </dl>
      {canPay ? (
        <Button look="primary" className="h-10! px-4!" busy={pay.isPending} onClick={() => pay.mutate(undefined)}>
          Pay with Stripe
          <ArrowRight />
        </Button>
      ) : (
        <p className="text-sm text-muted">We will email you when payment is ready.</p>
      )}
    </Card>
  );
}

function Quote({ token, quote: q }: { token: string; quote: Portal["quotes"][number] }) {
  const [name, setName] = useState("");
  const accept = useAct(() => acceptQuote({ data: { token, id: q.id, name } }), {
    done: "Quote accepted. Thank you.",
    after: ({ url }) => url && location.assign(url),
  });
  return (
    <Card
      title={q.title}
      aside={q.status !== "sent" && <Tag tone="green">{q.status === "paid" ? "Paid" : "Accepted"}</Tag>}
    >
      {q.scope && <p className="mb-4 leading-relaxed whitespace-pre-line text-ink-2">{q.scope}</p>}
      <dl className="space-y-1.5">
        {q.items.map((i, at) => (
          <div key={`${at}-${i.label}`} className="flex justify-between gap-4 text-ink-2">
            <dt>{i.label}</dt>
            <dd className="tabular-nums">{money(i.cents)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-line pt-1.5 font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums">{money(q.items.reduce((sum, i) => sum + i.cents, 0))}</dd>
        </div>
      </dl>
      {q.status === "sent" && (
        <form
          className="mt-5 flex items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            accept.mutate(undefined);
          }}
        >
          <div className="flex-1">
            <Field label="Your full name" error={accept.problem("name")}>
              <Input
                required
                minLength={2}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          </div>
          <Button type="submit" look="primary" busy={accept.isPending}>
            Accept quote
          </Button>
        </form>
      )}
    </Card>
  );
}

function Ask({ token, client, sender }: { token: string; client: boolean; sender: string }) {
  const [text, setText] = useState("");
  const ask = useAct(() => requestChange({ data: { token, text } }), {
    done: client ? "Sent. We will take it from here." : "Sent. Thank you, we will make that change.",
    after: () => setText(""),
  });
  return (
    <Card title={client ? "Ask for a change" : "Tell us what you would change"}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate(undefined);
        }}
      >
        <Field
          label={client ? "What would you like changed?" : "What is wrong, missing or not like you?"}
          hint={
            client
              ? "Small changes are part of your plan. If it is a bigger job, we send a quote first."
              : `Anything at all: colors, photos, wording, a service we left out. ${sender} reads every one and replies personally.`
          }
          error={ask.problem("text")}
        >
          <Textarea required minLength={3} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Button type="submit" look="primary" busy={ask.isPending}>
          {client ? "Send request" : "Send feedback"}
        </Button>
      </form>
    </Card>
  );
}

/** The agreement as the client reads it, with the sections on guarantees and liability in bold. */
function AgreementText({ body }: { body: string }) {
  return agreementLines(body).map((l, i) => (
    // oxlint-disable-next-line react/no-array-index-key
    <span key={i} className={l.strong ? "font-semibold text-ink" : undefined}>
      {l.text}
      {"\n"}
    </span>
  ));
}
