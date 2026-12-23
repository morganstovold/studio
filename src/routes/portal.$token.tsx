import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Check, Copy, ExternalLink, Mail, Phone, RefreshCw } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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
import { canDecline, HEADLINE, ROAD, SITES_TARGET, type Stage, stepsDone, type Want, WANTS } from "~/lib/portal.ts";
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

const Card = ({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) => (
  <section className="border-t-2 border-ink bg-surface p-5 shadow-card sm:p-7">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="font-serif text-xl">{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);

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
  return (
    <div className="portal min-h-dvh bg-sunken">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex items-baseline justify-between gap-4 border-b-[3px] border-double border-ink pb-3">
          <p className="font-serif text-lg tracking-[0.14em] uppercase">{p.studio}</p>
          <p className="text-xs font-medium tracking-[0.16em] text-muted uppercase max-sm:hidden">Private</p>
        </div>
        <header className="py-8 sm:py-12">
          <p className="text-xs font-semibold tracking-[0.16em] text-brass uppercase">Prepared for {p.name}</p>
          <h1 className="mt-3 max-w-3xl font-serif text-4xl leading-[1.1] text-balance sm:text-5xl">{head.title}</h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-ink-2 sm:text-lg">{head.next}</p>
          <dl className="mt-8 grid gap-x-8 gap-y-4 border-y border-line-2 py-4 text-sm sm:grid-cols-3">
            <Fact label="Prepared for">{p.name}</Fact>
            <Fact label="Prepared by">
              {p.sender}, {p.studio}
            </Fact>
            <Fact label="Status">
              {p.stage === "declined" ? "Closed" : (ROAD[stepsDone(p.stage)]?.label ?? "Live")}
            </Fact>
          </dl>
        </header>
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="min-w-0 space-y-5 max-lg:order-2">
            {paid && (
              <p className="flex items-center gap-2 rounded-xl bg-green-bg px-4 py-3 text-sm text-green-fg">
                <Check className="size-4" />
                {p.paying
                  ? "Thank you. Your plan is active."
                  : "Thank you. We are confirming your payment with Stripe."}
              </p>
            )}
            {p.note && (
              <section className="border-l-2 border-brass py-1 pl-5 sm:pl-7">
                <p className="font-serif text-lg leading-relaxed whitespace-pre-line text-ink">{p.note}</p>
                <p className="mt-4 font-serif text-base text-ink-2 italic">{p.sender}</p>
              </section>
            )}
            {p.stage === "price" && <Plan terms={p.offer} sender={p.sender} wants={p.approved?.wants ?? null} />}
            {waiting && <Plan terms={agreed(waiting)} sender={p.sender} wants={null} />}
            {waiting && <Sign key={waiting.id} token={token} agreement={waiting} name={p.name} />}
            {signed && !p.paying && !paid && <Pay token={token} agreed={agreed(signed)} canPay={p.canPay} />}
            {p.sites.map((site) => (
              <Site key={site.id} site={site} />
            ))}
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
            {(client || p.prototype) && p.stage !== "declined" && (
              <Ask token={token} client={client} sender={p.sender} />
            )}
            {p.changes.length > 0 && (
              <Card title="Your requests">
                <ul className="divide-y divide-line">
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
              </Card>
            )}
            {p.invoices.length > 0 && (
              <Card title="Invoices">
                <ul className="divide-y divide-line">
                  {p.invoices.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
                      <span className="flex-1">
                        {i.url ? (
                          <a className="text-accent hover:underline" href={i.url} target="_blank" rel="noreferrer">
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
              </Card>
            )}
            {p.prototype && client && (
              <Card title="The first design">
                <p className="mb-4 leading-relaxed text-ink-2">The early design this started from.</p>
                <ButtonLink newTab href={`/c/${p.prototype.token}`} icon={<ExternalLink />}>
                  See the design
                </ButtonLink>
              </Card>
            )}
            {canDecline(p.stage) && <Decline token={token} sender={p.sender} />}
            {signed && (
              <details className="border-t-2 border-ink bg-surface p-5 text-sm shadow-card">
                <summary className="font-serif text-base">Your signed agreement</summary>
                <p className="mt-2 text-muted">
                  Signed by {signed.signerName}
                  {signed.signedAt && `, ${day(signed.signedAt)}`}
                </p>
                <p className="mt-2">
                  <a href={`/portal/${token}/agreement/${signed.id}`} className="underline underline-offset-2">
                    Download your signed copy
                  </a>
                </p>
                <div className="mt-3 leading-relaxed whitespace-pre-wrap">
                  <AgreementText body={signed.body} />
                </div>
              </details>
            )}
          </div>
          <aside className="space-y-5 max-lg:order-1 lg:sticky lg:top-6">
            {p.stage !== "declined" && <Road stage={p.stage} />}
            <Contact name={p.sender} studio={p.studio} contact={p.contact} />
          </aside>
        </div>
        <footer className="mt-12 border-t-[3px] border-double border-ink pt-4 text-sm text-muted">
          This page is private to {p.name}. It was made for you by {p.sender}, not sent in bulk.
        </footer>
      </main>
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{label}</dt>
    <dd className="mt-1 font-serif text-base">{children}</dd>
  </div>
);

/** Where they are on the way to a live site. A short line on a phone, every step beside the page on a large screen. */
function Road({ stage }: { stage: Stage }) {
  const done = stepsDone(stage);
  const now = ROAD[done];
  return (
    <section aria-label="Where things stand" className="border-t-2 border-ink bg-surface p-5 shadow-card">
      <div className="lg:hidden">
        <p className="text-sm font-medium">
          {now ? `Step ${done + 1} of ${ROAD.length}: ${now.label}` : "Every step is done"}
        </p>
        <div className="mt-3 flex gap-1" aria-hidden>
          {ROAD.map((step, at) => (
            <span
              key={step.key}
              className={cx("h-1 flex-1", at < done ? "bg-ink" : at === done ? "bg-brass" : "bg-line-2")}
            />
          ))}
        </div>
        {now && <p className="mt-3 text-sm leading-relaxed text-muted">{now.about}</p>}
      </div>
      <div className="max-lg:hidden">
        <h2 className="mb-5 text-xs font-semibold tracking-[0.14em] text-muted uppercase">Where things stand</h2>
        <ol>
          {ROAD.map((step, at) => {
            const state = at < done ? "done" : at === done ? "now" : "later";
            return (
              <li
                key={step.key}
                className="relative flex gap-3 pb-5 last:pb-0"
                aria-current={state === "now" && "step"}
              >
                {at < ROAD.length - 1 && (
                  <span
                    aria-hidden
                    className={cx("absolute top-6 bottom-0 left-[11px] w-px", at < done ? "bg-accent" : "bg-line-2")}
                  />
                )}
                <span
                  className={cx(
                    "relative flex size-[23px] shrink-0 items-center justify-center rounded-full font-serif text-xs tabular-nums",
                    state === "done" && "bg-accent text-surface",
                    state === "now" && "bg-surface text-ink ring-1 ring-ink",
                    state === "later" && "bg-hover text-muted",
                  )}
                >
                  {state === "done" ? <Check className="size-3.5" strokeWidth={3} /> : at + 1}
                </span>
                <span className="min-w-0 pt-0.5">
                  <span className={cx("block font-serif text-base leading-snug", state === "later" && "text-muted")}>
                    {step.label}
                    {state === "done" && <span className="sr-only"> (done)</span>}
                  </span>
                  {state === "now" && (
                    <span className="mt-1 block text-sm leading-relaxed text-muted">{step.about}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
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
              <p className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{PLANS[t.plan].label} plan</p>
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
function Domain({ token, siteId, domain, sender }: { token: string; siteId: string; domain: string; sender: string }) {
  const q = useQuery({
    queryKey: ["domain", token, siteId],
    queryFn: () => checkDomain({ data: { token, siteId } }),
    // Keeps looking by itself until everything is in place: new records take a few minutes to show.
    refetchInterval: (query) => (query.state.data?.up && query.state.data.forwards ? false : 30_000),
  });
  const d = q.data;
  const done = !!d?.up && d.forwards;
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
      ) : (
        <>
          <p className="leading-relaxed text-ink-2">
            Two small changes where your domain is managed (the company you pay for {domain} each year). Your email is
            not affected: nothing else is changed. If you would rather not do this yourself, reply to {sender} and we
            will do it together on a call.
          </p>
          <div className="mt-5 space-y-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium">1. Add one DNS record</h3>
                <Progress ok={d?.up} almost={d?.record === "right"} />
              </div>
              <div className="mt-2 rounded-lg border border-line px-3">
                <Value label="Type">CNAME</Value>
                <Value label="Name">www</Value>
                <Value label="Value">{SITES_TARGET}</Value>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {d?.record === "other"
                  ? `Right now www.${domain} points at ${d.pointsAt}. Change that record to the value above instead of adding a second one.`
                  : d?.record === "right" && !d.up
                    ? "The record is in place. The secure certificate is being made, which takes a few minutes."
                    : "If a www record already exists, change it to this instead of adding a second one. Leave any proxy or forwarding option on that record turned off."}
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium">2. Forward {domain} to www</h3>
                <Progress ok={d?.forwards} />
              </div>
              <div className="mt-2 rounded-lg border border-line px-3">
                <Value label="Forward">{domain}</Value>
                <Value label="To">{`https://www.${domain}`}</Value>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                It is usually called domain forwarding or a redirect. Choose permanent (301) if it asks.
              </p>
            </div>
          </div>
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
function Contact({ name, studio, contact }: { name: string; studio: string; contact: Portal["contact"] }) {
  return (
    <section className="border-t-2 border-ink bg-surface p-5 shadow-card">
      <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">Talk to a person</h2>
      <p className="mt-3 font-serif text-lg">{name}</p>
      <p className="text-sm text-muted">{studio}</p>
      <p className="mt-3 text-sm leading-relaxed text-ink-2">
        Rather talk it through? {contact.phone ? "Call, text or write." : "Write any time."} Nothing here has to happen
        on this page.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {contact.phone && (
          <ButtonLink look="primary" href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`} icon={<Phone />}>
            {contact.phone}
          </ButtonLink>
        )}
        {contact.email && (
          <ButtonLink href={`mailto:${contact.email}`} icon={<Mail />}>
            {contact.email}
          </ButtonLink>
        )}
        {!contact.phone && !contact.email && <p className="text-sm text-muted">Reply to any email from {name}.</p>}
      </div>
    </section>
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
    <section className="overflow-hidden border-t-2 border-ink bg-surface shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <div>
          <h2 className="font-serif text-xl">The design</h2>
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
  return (
    <Card
      title={site.domain ?? site.name}
      aside={
        <Tag tone={live ? "green" : site.status === "paused" ? "red" : "blue"}>
          {SITE_STATUS[site.status] ?? site.status}
        </Tag>
      }
    >
      <p className="leading-relaxed text-ink-2">
        {live
          ? `Your site is up and looked after. Last updated ${day(site.updatedAt)}.`
          : site.status === "review"
            ? "Your site is ready for you to look at. We will send you the address to check."
            : site.status === "paused"
              ? "Your site is paused. Reply to any of our emails to bring it back."
              : "We are working on it. You will see it here before it goes live."}
      </p>
      {live && site.domain && (
        <div className="mt-4">
          <ButtonLink
            newTab
            look="primary"
            className="h-10! px-4!"
            href={`https://${site.domain}`}
            icon={<ExternalLink />}
          >
            Visit your site
          </ButtonLink>
        </div>
      )}
    </Card>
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
