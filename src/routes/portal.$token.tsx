import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  PenLine,
  Receipt,
  RefreshCw,
} from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { z } from "zod";

import {
  Button,
  ButtonLink,
  Checkbox,
  cx,
  Empty,
  Field,
  Input,
  Loading,
  Segmented,
  problemText,
  Tag,
  Textarea,
  useAct,
} from "~/components/ui.tsx";
import { agreementLines } from "~/lib/agreement.ts";
import { day, money } from "~/lib/format.ts";
import { dueToday, isPlan, PLANS, standard, type Terms } from "~/lib/plans.ts";
import {
  canDecline,
  HEADLINE,
  ROAD,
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
  confirmPayment,
  declineDeal,
  getPortal,
  payPlan,
  requestChange,
  signAgreement,
} from "~/server/portal.ts";

export const Route = createFileRoute("/portal/$token")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  validateSearch: z.object({ paid: z.number().optional() }),
  component: PortalPage,
});

type Portal = Awaited<ReturnType<typeof getPortal>>;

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
  const { paid } = Route.useSearch();
  const q = useQuery({
    queryKey: ["portal", token],
    queryFn: () => getPortal({ data: { token } }),
    refetchInterval: (query) => (paid && !query.state.data?.paying ? 3000 : false),
  });
  const paying = q.data?.paying;
  const refetch = q.refetch;
  // Back from paying: ask Stripe once, so the page does not depend on Stripe's own message reaching us.
  useEffect(() => {
    if (!paid || paying !== false) return;
    void confirmPayment({ data: { token } }).then(
      () => refetch(),
      () => undefined,
    );
  }, [paid, paying, token, refetch]);
  if (q.isError) return <Empty title="This page is not available">{problemText(q.error)}</Empty>;
  if (!q.data) return <Loading />;
  const p = q.data;
  const signed = p.agreements.find((a) => a.status === "signed");
  const waiting = p.agreements.find((a) => a.status === "sent");
  const client = p.stage === "building" || p.stage === "live";
  const head = HEADLINE[p.stage];
  const open = p.changes.filter((c) => c.status !== "done").length;
  const owed = p.invoices.filter((i) => i.status !== "paid").length;
  const done = stepsDone(p.stage);
  return (
    <div className="portal min-h-dvh bg-sunken">
      <main className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <p className="font-serif text-lg">{p.studio}</p>
          <p className="truncate text-muted">Private page for {p.name}</p>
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
          {signed && !p.paying && !paid && <Pay token={token} agreed={agreed(signed)} canPay={p.canPay} />}
          {p.sites
            .filter((site) => site.domain && site.status !== "paused")
            .map((site) => (
              <Domain key={site.id} token={token} siteId={site.id} domain={site.domain!} sender={p.sender} />
            ))}
          {p.prototype && !client && <Preview token={p.prototype.token} changed={p.prototype.updatedAt} />}
          {p.stage === "design" && <Approve token={token} sender={p.sender} />}
          {p.quotes.map((x) => (
            <Quote key={x.id} token={token} quote={x} />
          ))}

          <section
            aria-label="Everything else"
            className="overflow-hidden rounded-2xl bg-raised shadow-card empty:hidden"
          >
            {p.sites.map((site) => (
              <Site key={site.id} site={site} />
            ))}
            {(client || p.prototype) && p.stage !== "declined" && (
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
                      <span className="tabular-nums">{money(i.cents)}</span>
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
            {p.prototype && client && (
              <a
                href={`/c/${p.prototype.token}`}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-12 items-center gap-3 border-b border-line px-5 py-3 text-sm last:border-0 hover:bg-hover"
              >
                <Globe className="size-4 shrink-0 text-muted" />
                <span className="flex-1 font-medium">The first design</span>
                <ExternalLink className="size-4 text-muted" />
              </a>
            )}
          </section>
          {canDecline(p.stage) && <Decline token={token} sender={p.sender} />}
        </div>
        <Contact name={p.sender} contact={p.contact} />
      </main>
    </div>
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

function Domain({ token, siteId, domain, sender }: { token: string; siteId: string; domain: string; sender: string }) {
  const q = useQuery({
    queryKey: ["domain", token, siteId],
    queryFn: () => checkDomain({ data: { token, siteId } }),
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
      {done ? (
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
          <label className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">
              {d?.provider && !chosen ? "It looks like your domain is managed at" : "My domain is managed at"}
            </span>
            <select
              value={id}
              onChange={(e) => setChosen(e.target.value)}
              className="h-9 rounded-md border border-line bg-transparent px-2 font-medium"
            >
              {DNS_GUIDES.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
              <option value="other">Somewhere else, or not sure</option>
            </select>
            {guide && (
              <a href={guide.signIn} target="_blank" rel="noreferrer" className="text-accent underline">
                Sign in to {guide.name.split(" (")[0]}
              </a>
            )}
          </label>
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
            x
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
    <Card title="Happy with the design?">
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
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-accent)]"
                  checked={on}
                  onChange={() => setWants(on ? wants.filter((key) => key !== want.key) : [...wants, want.key])}
                />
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
          The design looks good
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
        <Field label="What is in the way? Optional.">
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
      <p className="mt-1">This page is private to you. Nothing here has to happen on this page.</p>
    </footer>
  );
}

const SCREENS = [
  { value: "large", label: "Computer" },
  { value: "phone", label: "Phone" },
] as const;
/** A computer screen is drawn at this width and shrunk to fit, so they see the real layout and not a squeezed one. */
const LARGE = 1280;
const PHONE = 390;

/** The design itself, on the page, as it looks on a computer and on a phone. */
function Preview({ token, changed }: { token: string; changed: number }) {
  // Until they choose, a phone shows the phone view and anything wider shows the computer view.
  const [chosen, setScreen] = useState<(typeof SCREENS)[number]["value"] | null>(null);
  const [room, setRoom] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    setRoom(el.clientWidth);
    return () => watch.disconnect();
  }, []);
  const screen = chosen ?? (room > 0 && room < 560 ? "phone" : "large");
  const href = `/c/${token}`;
  const width = screen === "large" ? LARGE : Math.min(PHONE, room || PHONE);
  const scale = screen === "large" && room ? Math.min(1, room / LARGE) : 1;
  // Tall enough to show a first screen and invite scrolling, without swallowing the page.
  const height = screen === "large" ? Math.round(Math.max(360, Math.min(640, room * 0.62))) : 640;
  return (
    <section className="overflow-hidden rounded-2xl bg-raised shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-base font-semibold">The design</h2>
          <p className="text-xs text-muted">
            Updated {day(changed).replace(/^Today$/, "today")}. Scroll inside it to see the whole page.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented label="Screen size" value={screen} options={SCREENS} onPick={setScreen} />
          <ButtonLink newTab look="primary" href={href} icon={<ExternalLink />}>
            Open full size
          </ButtonLink>
        </div>
      </div>
      <div ref={box} className="flex justify-center bg-hover" style={{ height }}>
        {room > 0 && (
          <iframe
            key={screen}
            src={href}
            title="Your design"
            className={cx("origin-top-left bg-white", screen === "phone" && "shadow-card")}
            style={{
              width,
              height: height / scale,
              transform: scale < 1 ? `scale(${scale})` : undefined,
              // A shrunk frame still takes its full width in the layout, so it is pulled back to what shows.
              marginRight: scale < 1 ? width * (scale - 1) : undefined,
              marginBottom: scale < 1 ? (height / scale) * (scale - 1) : undefined,
            }}
          />
        )}
      </div>
    </section>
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
              ? "Ready for you to look at. We will send you the address."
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
          <Field label="Your full name">
            <Input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Your email">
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
  const pay = useAct(() => payPlan({ data: { token } }), { after: ({ url }) => location.assign(url) });
  if (!t) return null;
  const first = t.freeMonths > 0 ? 0 : t.price;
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
            <Field label="Your full name">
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
    done: client ? "Sent. We will take it from here." : "Sent. Thank you, we will rework the design.",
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
