/**
 * A client's own steps to get their advertising running, on their page. One step is open at a time, in order: agree
 * to the terms, say what to advertise, set up payment. The rest is ours, and the page says where that stands.
 */
import { ArrowRight, Check } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { day, mid, money } from "~/lib/format.ts";
import { agreeAds, confirmAdPayment, type getPortal, payAds, saveAdBrief } from "~/server/portal.ts";

import { Button, Checkbox, cx, Field, Input, Textarea, useAct } from "./ui.tsx";

type Portal = Extract<Awaited<ReturnType<typeof getPortal>>, { locked: false }>;
type Ads = NonNullable<Portal["ads"]>;

const Box = ({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) => (
  <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-6">
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);

/** Where a client's advertising stands, in a sentence. */
export function adsHeadline(a: Ads, sender: string): { title: string; next: string } {
  const open = a.steps.find((step) => step.open && step.who === "client");
  if (a.status === "ended") return { title: "Your advertising has ended", next: `To start again, reply to ${sender}.` };
  if (a.status === "active")
    return {
      title: "Your ads are running",
      next: "A report of what Google charged, with clicks and calls, comes each month.",
    };
  if (a.late)
    return {
      title: "Your ads are paused",
      next: "The last bank payment did not go through. They start again when it does.",
    };
  if (a.status === "paused")
    return { title: "Your ads are paused", next: `${sender} will be in touch about starting them again.` };
  if (open?.key === "agree")
    return { title: "Advertising: read and agree to the terms", next: "Three short steps, then we build your ads." };
  if (open?.key === "brief")
    return {
      title: "Advertising: tell us what to advertise",
      next: "A few questions so the ads bring the right calls.",
    };
  if (open?.key === "pay")
    return { title: "Advertising: set up payment", next: "Connect your bank account and pay the first month." };
  if (!a.fundedAt)
    return {
      title: "Your first payment is on its way",
      next: "A bank payment takes up to a week to clear. We are building your ads meanwhile, and they start once it has.",
    };
  return {
    title: "We are getting your ads ready",
    next: "Your payment has cleared. Your ads start as soon as they are built.",
  };
}

/** A short notice for the top of their page while a step is waiting on them. */
export function AdsNotice({ ads: a, sender, onOpen }: { ads: Ads; sender: string; onOpen: () => void }) {
  const mine = a.steps.some((step) => step.open && step.who === "client");
  if (!mine && !a.late) return null;
  const head = adsHeadline(a, sender);
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-2xl bg-raised px-5 py-4 text-sm shadow-card">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{head.title}</p>
        <p className="mt-0.5 text-muted">{head.next}</p>
      </div>
      <Button look="primary" onClick={onOpen}>
        Open advertising
        <ArrowRight />
      </Button>
    </section>
  );
}

export function AdsSteps({
  token,
  ads: a,
  name,
  sender,
  canPay,
  returned,
}: {
  token: string;
  ads: Ads;
  /** The client's own name, for the words they agree to. */
  name: string;
  sender: string;
  canPay: boolean;
  /** They have just come back from the payment page. */
  returned: boolean;
}) {
  const head = adsHeadline(a, sender);
  const mine = a.steps.filter((step) => step.who === "client");
  const open = mine.find((step) => step.open)?.key;
  // Back from paying: ask Stripe once, so the page does not wait on Stripe's own message.
  const confirm = useAct(() => confirmAdPayment({ data: { token } }));
  const ask = confirm.mutate;
  useEffect(() => {
    if (returned && !a.paying) ask(undefined);
  }, [returned, a.paying, ask]);
  return (
    <>
      <Box title="Advertising">
        <p className="font-serif text-2xl">{head.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">{head.next}</p>
        <dl className="mt-4 space-y-1.5 text-sm text-ink-2">
          <div className="flex justify-between gap-4">
            <dt>Ad budget each month, paid to Google for you at cost</dt>
            <dd className="tabular-nums">{money(a.budget)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Management each month</dt>
            <dd className="tabular-nums">{money(a.fee)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-line pt-1.5 font-semibold text-ink">
            <dt>Each month, from your bank account</dt>
            <dd className="tabular-nums">{money(a.charge)}</dd>
          </div>
        </dl>
        {a.fundedAt && a.status !== "ended" && (
          <p className="mt-3 text-sm text-muted">
            {money(Math.max(a.balance, 0))} of your budget is still to be spent.
          </p>
        )}
        <ol className="mt-5 space-y-2 text-sm">
          {a.steps
            .filter((step) => step.who !== "you" || step.key === "launch")
            .map((step) => (
              <li key={step.key} className="flex items-center gap-2.5">
                <span
                  className={cx(
                    "flex size-5 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-semibold",
                    step.done
                      ? "bg-green-bg text-green-fg"
                      : step.key === open
                        ? "bg-accent text-on-accent"
                        : "bg-hover text-muted",
                  )}
                >
                  {step.done ? <Check className="size-3" /> : ""}
                </span>
                <span className={cx(step.done ? "text-muted" : step.key === open ? "font-medium" : "text-ink-2")}>
                  {step.key === "launch" ? "We build your ads and turn them on" : step.label}
                </span>
              </li>
            ))}
        </ol>
      </Box>
      {returned && !a.fundedAt && (
        <p className="flex items-center gap-2 rounded-xl bg-green-bg px-4 py-3 text-sm text-green-fg">
          <Check className="size-4" />
          {a.paying
            ? "Thank you. Your bank payment is on its way and takes up to a week to clear."
            : "Thank you. We are confirming your payment with Stripe."}
        </p>
      )}
      {open === "agree" && <Agree token={token} ads={a} name={name} />}
      {open === "brief" && <Brief token={token} ads={a} />}
      {open === "pay" && <Pay token={token} ads={a} canPay={canPay} sender={sender} />}
      {a.agreed && (
        <details className="rounded-2xl bg-raised px-5 py-4 text-sm shadow-card">
          <summary className="cursor-pointer font-medium">
            The advertising terms you agreed to
            <span className="ml-2 font-normal text-muted">
              {a.agreed.name}, {mid(day(a.agreed.at))}
            </span>
          </summary>
          <TermsText lines={a.terms} />
        </details>
      )}
      {a.brief && open !== "brief" && a.status !== "ended" && (
        <details className="rounded-2xl bg-raised px-5 py-4 text-sm shadow-card">
          <summary className="cursor-pointer font-medium">What you asked us to advertise</summary>
          <div className="mt-4">
            <Brief token={token} ads={a} bare />
          </div>
        </details>
      )}
    </>
  );
}

const TermsText = ({ lines }: { lines: readonly string[] }) => (
  <div className="mt-3 space-y-2.5 leading-relaxed text-ink-2">
    {lines.map((line) => (
      <p key={line}>{line}</p>
    ))}
  </div>
);

function Agree({ token, ads: a, name: company }: { token: string; ads: Ads; name: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [agree, setAgree] = useState(false);
  const words = `I have read these terms, I can agree to them for ${company}, and typing my name here counts as my signature.`;
  const sign = useAct(() => agreeAds({ data: { token, name, email, agree: true, charge: a.charge } }), {
    done: "Agreed. Thank you.",
  });
  return (
    <Box title="Step 1. The advertising terms">
      <section
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        aria-label="Advertising terms"
        className="max-h-96 overflow-y-auto rounded-xl border border-line-2 px-4 pb-4 text-sm"
      >
        <TermsText lines={a.terms} />
      </section>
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
            <Checkbox on={agree} onChange={setAgree} label={words} />
          </span>
          {/* The checkbox has the same words as its name. Pressing them works too. */}
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
          <span aria-hidden onClick={() => setAgree((on) => !on)}>
            {words}
          </span>
        </div>
        <Button type="submit" look="primary" busy={sign.isPending} disabled={!agree} className="h-10! px-4!">
          Agree to these terms
        </Button>
      </form>
    </Box>
  );
}

function Brief({ token, ads: a, bare }: { token: string; ads: Ads; bare?: boolean }) {
  const [services, setServices] = useState(a.brief?.services ?? "");
  const [area, setArea] = useState(a.brief?.area ?? "");
  const [phone, setPhone] = useState(a.brief?.phone ?? "");
  const [notes, setNotes] = useState(a.brief?.notes ?? "");
  const save = useAct(() => saveAdBrief({ data: { token, services, area, phone, notes } }), {
    done: a.brief ? "Saved" : "Thank you. That is what we will build from.",
  });
  const form = (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <Field
        label="What do you most want calls about?"
        hint="The work you want more of, most wanted first."
        error={save.problem("services")}
      >
        <Textarea required rows={3} value={services} onChange={(e) => setServices(e.target.value)} />
      </Field>
      <Field
        label="Where are your customers?"
        hint="Towns you serve, or how far you travel."
        error={save.problem("area")}
      >
        <Input required value={area} onChange={(e) => setArea(e.target.value)} />
      </Field>
      <Field label="Which phone number should the ads ring?" error={save.problem("phone")}>
        <Input required type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <Field label="Anything we should not advertise, or anything else?" error={save.problem("notes")}>
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Button
        type="submit"
        look={bare ? "plain" : "primary"}
        busy={save.isPending}
        className={bare ? "" : "h-10! px-4!"}
      >
        {a.brief ? "Save changes" : "Send"}
      </Button>
    </form>
  );
  return bare ? form : <Box title="Step 2. What to advertise">{form}</Box>;
}

function Pay({ token, ads: a, canPay, sender }: { token: string; ads: Ads; canPay: boolean; sender: string }) {
  const pay = useAct(() => payAds({ data: { token } }), { after: ({ url }) => location.assign(url) });
  return (
    <Box title="Step 3. Payment">
      <p className="text-sm leading-relaxed text-ink-2">
        {money(a.charge)} is taken from your bank account today and on this day each month: {money(a.budget)} for the
        ads themselves and {money(a.fee)} for managing them. You connect your bank on Stripe's own page, and your bank
        details never touch this page.
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        A bank payment takes up to a week to clear. Your ads start once the first one has.
      </p>
      <div className="mt-4">
        {canPay ? (
          <Button look="primary" className="h-10! px-4!" busy={pay.isPending} onClick={() => pay.mutate(undefined)}>
            Connect your bank with Stripe
            <ArrowRight />
          </Button>
        ) : (
          <p className="text-sm text-muted">{sender} will let you know when payment is ready.</p>
        )}
      </div>
    </Box>
  );
}
