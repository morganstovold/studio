import { Check, CircleAlert, Clock, Pause, Play } from "lucide-react";
import { type ReactNode, useState } from "react";

import { AD_DEFAULTS, type AdStep, type AdStepKey, daysLeft, feeOf, lower } from "~/lib/ads.ts";
import { day, mid, money } from "~/lib/format.ts";
import {
  addAdLine,
  confirmAdLimits,
  endAds,
  type getCompany,
  pauseAds,
  recordAdSpend,
  runAds,
  setAdAccountNumber,
  setAdCard,
  settleAdAlert,
  startAds,
} from "~/server/fns.ts";

import { Block } from "./site.tsx";
import { Amount, Button, Checkbox, Confirm, cx, DayPick, Field, Input, Segmented, Tag, useAct } from "./ui.tsx";

type Company = Awaited<ReturnType<typeof getCompany>>;
type Ads = NonNullable<Company["ads"]>;

const dollars = (text: string) => Math.round(Number(text.replace(/[$,\s]/g, "")) * 100);
const STATUS: Record<Ads["account"]["status"], [string, "gray" | "green" | "amber" | "red"]> = {
  setup: ["Being set up", "gray"],
  active: ["Running", "green"],
  paused: ["Paused", "amber"],
  ended: ["Ended", "gray"],
};
const WHO: Record<AdStep["who"], string> = { you: "You", client: "Client", bank: "Their bank" };
const KIND: Record<Ads["lines"][number]["kind"], string> = {
  paid: "Paid ahead",
  spend: "Spent at Google",
  fee: "Your fee",
  refund: "Returned to them",
  adjust: "Correction",
};

export function AdsTab({ record: r }: { record: Company }) {
  const c = r.company;
  const a = r.ads;
  if (!a) return <Start companyId={c.id} name={c.name} client={c.status === "client"} />;
  const acct = a.account;
  const [label, tone] = STATUS[acct.status];
  const next = a.steps.find((step) => step.open && step.who === "you");
  const theirs = a.steps.find((step) => step.open && step.who !== "you");
  return (
    <>
      {acct.alert && <Alert companyId={c.id} text={acct.alert} />}
      {a.stale && (
        <p className="m-5 mb-0 rounded-xl bg-red-bg px-4 py-3 text-sm text-red-fg">
          {a.connected
            ? "The spending for this account has not been read for over three hours while its ads run."
            : "No spending has been entered for over a day while these ads run. Enter what Google shows below."}
        </p>
      )}
      <Block title="Advertising" action={<Tag tone={tone}>{label}</Tag>}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          <Figure label="Ad budget">{money(acct.budget)} a month</Figure>
          <Figure label="Your fee">{money(a.fee)} a month</Figure>
          <Figure label="They pay">{money(a.charge)} a month</Figure>
          <Figure label="Limit at Google">{money(a.daily)} a day</Figure>
        </dl>
        {acct.status === "paused" && acct.pausedWhy && <p className="mt-3 text-sm text-amber-fg">{acct.pausedWhy}</p>}
        <p className="mt-3 text-sm text-muted">
          {acct.status === "ended"
            ? "The advertising has ended and no further payment is taken."
            : next
              ? `Your next step: ${lower(next.label)}.`
              : theirs
                ? `Waiting on ${WHO[theirs.who].toLowerCase()}: ${lower(theirs.label)}.`
                : acct.status === "active"
                  ? a.connected
                    ? "Studio reads the spending every hour and pauses the ads if the money runs low."
                    : "Google Ads is not connected yet, so enter the spending below as Google shows it. The limits inside Google are what hold it to the budget."
                  : ""}
        </p>
      </Block>
      <Block title="Steps">
        <ol className="divide-y divide-line rounded-xl shadow-card">
          {a.steps.map((step, index) => (
            <li key={step.key} className="px-4 py-3">
              <div className="flex items-center gap-3 text-sm">
                <Mark step={step} n={index + 1} />
                <span className={cx("min-w-0 flex-1", step.done ? "text-ink-2" : "font-medium")}>{step.label}</span>
                <Tag tone={step.who === "you" ? "blue" : "gray"}>{WHO[step.who]}</Tag>
              </div>
              <div className="pl-9">
                <StepBody step={step} ads={a} companyId={c.id} portalUrl={r.portalUrl} />
              </div>
            </li>
          ))}
        </ol>
      </Block>
      {(acct.launchedAt || a.lines.length > 0) && <Money ads={a} companyId={c.id} />}
      {acct.status !== "ended" && acct.offeredAt && <Controls ads={a} companyId={c.id} name={c.name} />}
    </>
  );
}

const Figure = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-muted">{label}</dt>
    <dd className="mt-0.5 font-medium tabular-nums">{children}</dd>
  </div>
);

function Mark({ step, n }: { step: AdStep; n: number }) {
  return (
    <span
      className={cx(
        "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
        step.done ? "bg-green-bg text-green-fg" : step.open ? "bg-accent text-on-accent" : "bg-hover text-muted",
      )}
    >
      {step.done ? <Check className="size-3.5" /> : n}
    </span>
  );
}

function Alert({ companyId, text }: { companyId: string; text: string }) {
  const settle = useAct(() => settleAdAlert({ data: { companyId } }), { done: "Noted" });
  return (
    <div className="m-5 mb-0 flex flex-wrap items-center gap-3 rounded-xl bg-red-bg px-4 py-3 text-sm text-red-fg">
      <CircleAlert className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 font-medium">{text}</p>
      <Button busy={settle.isPending} onClick={() => settle.mutate(undefined)}>
        I paused them at Google
      </Button>
    </div>
  );
}

/** Budget and fee, before anything exists or while the client has not yet agreed. */
function Terms({
  companyId,
  from,
  action,
  done,
}: {
  companyId: string;
  from: { budget: number; feePercent: number; feeMin: number };
  action: string;
  done: string;
}) {
  const [budget, setBudget] = useState(String(from.budget / 100));
  const [percent, setPercent] = useState(String(from.feePercent));
  const [least, setLeast] = useState(String(from.feeMin / 100));
  const terms = { budget: dollars(budget), feePercent: Number(percent), feeMin: dollars(least) };
  const ok = Number.isFinite(terms.budget) && Number.isFinite(terms.feePercent) && Number.isFinite(terms.feeMin);
  const save = useAct(() => startAds({ data: { companyId, ...terms } }), { done });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Ad budget each month"
          error={save.problem("budget")}
          hint={`At least ${money(AD_DEFAULTS.budgetMin)}. All of it goes to Google.`}
        >
          <Amount value={budget} onChange={setBudget} />
        </Field>
        <Field label="Your fee, percent of budget" error={save.problem("feePercent")}>
          <Amount unit="percent" max={100} value={percent} onChange={setPercent} />
        </Field>
        <Field label="Your fee, at least" error={save.problem("feeMin")}>
          <Amount value={least} onChange={setLeast} />
        </Field>
      </div>
      {ok && (
        <p className="text-sm text-ink-2">
          They pay <span className="font-medium tabular-nums">{money(terms.budget + feeOf(terms))}</span> a month by
          bank debit: {money(terms.budget)} for ads and {money(feeOf(terms))} to you.
        </p>
      )}
      <Button type="submit" look="primary" busy={save.isPending} disabled={!ok}>
        {action}
      </Button>
    </form>
  );
}

function Start({ companyId, name, client }: { companyId: string; name: string; client: boolean }) {
  return (
    <Block title="Advertising">
      <p className="mb-4 max-w-prose text-sm leading-relaxed text-ink-2">
        Run Google Ads for {name}. They pay you the budget and your fee each month by bank debit, ahead of the ads, and
        you pay Google. Starting puts the steps on their page: they agree to the terms, say what to advertise and set up
        payment, while you make their account and card. Ads cannot be turned on until their first payment has cleared.
      </p>
      {!client && (
        <p className="mb-4 rounded-xl bg-amber-bg px-4 py-3 text-sm text-amber-fg">
          {name} is not a paying client yet. You can still start, but ads need a finished site to send people to.
        </p>
      )}
      <Terms
        companyId={companyId}
        from={{ budget: AD_DEFAULTS.budgetMin, feePercent: AD_DEFAULTS.feePercent, feeMin: AD_DEFAULTS.feeMin }}
        action="Start ads onboarding"
        done="Started. The steps are on their page."
      />
    </Block>
  );
}

const say = (key: AdStepKey, a: Ads): string | null => {
  const acct = a.account;
  if (key === "agree" && acct.agreedAt)
    return `${acct.agreedName} (${acct.agreedEmail}) agreed ${mid(day(acct.agreedAt))}.`;
  if (key === "pay" && acct.subscriptionId)
    return `Bank debit of ${money(a.charge)} a month is set up${acct.subscriptionStatus ? `, ${acct.subscriptionStatus.replace("_", " ")}` : ""}.`;
  if (key === "funded")
    return acct.fundedAt
      ? `Cleared ${mid(day(acct.fundedAt))}.`
      : acct.subscriptionId
        ? "A bank debit takes up to a week to clear. This ticks itself when Stripe says the money has arrived."
        : null;
  if (key === "account" && acct.externalId)
    return `Account ${acct.externalId.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3")}.`;
  if (key === "card" && acct.cardLast4) return `Card ending ${acct.cardLast4}, ${money(acct.cardLimit ?? 0)} a month.`;
  if (key === "campaign" && acct.capsAt) return `Confirmed ${mid(day(acct.capsAt))}.`;
  if (key === "launch" && acct.launchedAt) return `Turned on ${mid(day(acct.launchedAt))}.`;
  return null;
};

function StepBody({
  step,
  ads: a,
  companyId,
  portalUrl,
}: {
  step: AdStep;
  ads: Ads;
  companyId: string;
  portalUrl: string | null;
}) {
  const acct = a.account;
  const said = say(step.key, a);
  const note = (text: ReactNode) => <p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>;
  if (step.key === "terms")
    return acct.agreedAt || acct.subscriptionId ? (
      note(`${money(acct.budget)} for ads and ${money(a.fee)} for you, each month. Fixed now that they have agreed.`)
    ) : (
      <details className="mt-1.5 text-sm">
        <summary className="cursor-pointer text-muted">
          {money(acct.budget)} for ads and {money(a.fee)} for you. Change
        </summary>
        <div className="mt-3">
          <Terms companyId={companyId} from={acct} action="Save terms" done="Terms saved" />
        </div>
      </details>
    );
  if (step.key === "brief" && acct.brief)
    return (
      <dl className="mt-2 space-y-1.5 text-sm">
        {(
          [
            ["Wants calls about", acct.brief.services],
            ["Where", acct.brief.area],
            ["Phone for ads", acct.brief.phone],
            ["Notes", acct.brief.notes],
          ] as const
        )
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="grid grid-cols-[8.5rem_1fr] gap-2">
              <dt className="text-muted">{label}</dt>
              <dd className="whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
      </dl>
    );
  if (!step.done && !step.open) return note(`After: ${step.waitsOn.map(lower).join(", ")}.`);
  if (step.who === "client" && !step.done)
    return note(
      portalUrl
        ? "Waiting on them. It is on their page, under Advertising."
        : "Open their page first, in Billing, so they can do this.",
    );
  if (step.key === "account") return <AccountNumber companyId={companyId} said={said} had={acct.externalId} />;
  if (step.key === "card") return <Card companyId={companyId} ads={a} said={said} />;
  if (step.key === "campaign" && !step.done) return <Limits companyId={companyId} ads={a} />;
  if (step.key === "launch" && !step.done) return <Launch companyId={companyId} ads={a} />;
  return said ? note(said) : null;
}

function AccountNumber({ companyId, said, had }: { companyId: string; said: string | null; had: string | null }) {
  const [number, setNumber] = useState("");
  const save = useAct(() => setAdAccountNumber({ data: { companyId, number } }), {
    done: "Account saved",
    after: () => setNumber(""),
  });
  return (
    <div className="mt-1.5 space-y-2 text-sm">
      {said ? (
        <p className="text-muted">{said}</p>
      ) : (
        <p className="leading-relaxed text-muted">
          In your Google Ads manager account: Accounts, the plus button, Create new account. Name it after the client,
          US dollars, Pacific time. Then copy its ten-digit number here.
        </p>
      )}
      <form
        className="flex max-w-sm gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Input
          aria-label="Google Ads account number"
          placeholder={had ? "Change the number" : "123-456-7890"}
          inputMode="numeric"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <Button type="submit" busy={save.isPending} disabled={!number.trim()}>
          Save
        </Button>
      </form>
    </div>
  );
}

function Card({ companyId, ads: a, said }: { companyId: string; ads: Ads; said: string | null }) {
  const [last4, setLast4] = useState("");
  const [limit, setLimit] = useState(String(a.cardLimit / 100));
  const save = useAct(() => setAdCard({ data: { companyId, last4, limit: dollars(limit) } }), {
    done: "Card saved",
    after: () => setLast4(""),
  });
  return (
    <div className="mt-1.5 space-y-2 text-sm">
      {said ? (
        <p className="text-muted">{said}</p>
      ) : (
        <ol className="list-decimal space-y-1 pl-4 leading-relaxed text-muted">
          <li>
            On American Express, make a virtual card for this client alone. Limit{" "}
            <span className="font-medium text-ink">{money(a.cardLimit)}</span>, resetting monthly.
          </li>
          <li>In their Google Ads account, open Billing and add that card as the payment method.</li>
          <li>Type the card's last four digits here. The full number is never kept in Studio.</li>
        </ol>
      )}
      <p className="leading-relaxed text-muted">
        The limit sits above the {money(a.account.budget)} budget on purpose. Google's own limits hold the spending; a
        card that refuses an honest charge gets the account suspended.
      </p>
      <form
        className="flex max-w-md items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Last four digits" error={save.problem("last4")}>
          <Input
            inputMode="numeric"
            maxLength={4}
            autoComplete="off"
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <Field label="Monthly limit" error={save.problem("limit")}>
          <Amount value={limit} onChange={setLimit} />
        </Field>
        <Button type="submit" busy={save.isPending} disabled={last4.length !== 4}>
          Save
        </Button>
      </form>
    </div>
  );
}

function Limits({ companyId, ads: a }: { companyId: string; ads: Ads }) {
  const checks = [
    `Every campaign's daily budget adds up to ${money(a.daily)} or less.`,
    `An automated rule pauses all campaigns when the month's cost reaches ${money(a.account.budget)}.`,
    "Calls and form messages are counted as conversions.",
    "Ads point at their live site, and every campaign is paused for now.",
  ];
  const [on, setOn] = useState<boolean[]>(checks.map(() => false));
  const save = useAct(() => confirmAdLimits({ data: { companyId } }), { done: "Limits confirmed" });
  return (
    <div className="mt-2 space-y-2.5 text-sm">
      <p className="leading-relaxed text-muted">
        Build the campaigns at Google from what they told you, and leave them paused. Tick each of these once it is true
        there: they are what keep a month from costing more than was paid.
      </p>
      {checks.map((text, index) => (
        <div key={text} className="flex items-start gap-2.5 leading-relaxed">
          <span className="mt-0.5">
            <Checkbox
              on={on[index] ?? false}
              onChange={(next) => setOn((all) => all.map((was, i) => (i === index ? next : was)))}
              label={text}
            />
          </span>
          <span aria-hidden>{text}</span>
        </div>
      ))}
      <Button busy={save.isPending} disabled={!on.every(Boolean)} onClick={() => save.mutate(undefined)}>
        Confirm the limits are set
      </Button>
    </div>
  );
}

function Launch({ companyId, ads: a }: { companyId: string; ads: Ads }) {
  const run = useAct(() => runAds({ data: { companyId } }), { done: "Ads are on" });
  return (
    <div className="mt-2 space-y-2.5 text-sm">
      <p className="leading-relaxed text-muted">
        {money(a.balance)} is paid ahead for ads.{" "}
        {a.connected
          ? "Studio will enable the campaigns at Google."
          : "Enable the campaigns at Google first, then press this so Studio starts counting."}
      </p>
      <Button look="primary" icon={<Play />} busy={run.isPending} onClick={() => run.mutate(undefined)}>
        Turn the ads on
      </Button>
    </div>
  );
}

function Money({ ads: a, companyId }: { ads: Ads; companyId: string }) {
  const [date, setDate] = useState(a.today);
  const [cost, setCost] = useState("");
  const spend = useAct(() => recordAdSpend({ data: { companyId, date, cents: dollars(cost) } }), {
    done: "Spending saved",
    after: () => setCost(""),
  });
  const [kind, setKind] = useState<"refund" | "adjust">("refund");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const line = useAct(() => addAdLine({ data: { companyId, kind, cents: dollars(amount), note } }), {
    done: "Added to the ledger",
    after: () => {
      setAmount("");
      setNote("");
    },
  });
  const lines = a.lines.toReversed();
  return (
    <Block title="Ad money">
      <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <Figure label="Left for ads">
          <span className={cx(a.low && a.account.status === "active" && "text-red-fg")}>{money(a.balance)}</span>
        </Figure>
        <Figure label="Covers">{daysLeft(a.balance, a.daily)} days at the daily limit</Figure>
        <Figure label="Last read">{a.account.checkedAt ? day(a.account.checkedAt) : "Never"}</Figure>
      </dl>
      {!a.connected && a.account.launchedAt && (
        <form
          className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-sunken p-3"
          onSubmit={(e) => {
            e.preventDefault();
            spend.mutate(undefined);
          }}
        >
          <Field label="Day" error={spend.problem("date")}>
            <DayPick past label="Day" value={date || null} onPick={(day) => setDate(day ?? "")} />
          </Field>
          <Field label="Cost that day at Google" error={spend.problem("cents")}>
            <Amount placeholder="$0.00" value={cost} onChange={setCost} />
          </Field>
          <Button type="submit" busy={spend.isPending} disabled={!cost.trim() || !Number.isFinite(dollars(cost))}>
            Save the day's spending
          </Button>
          <p className="basis-full text-xs leading-relaxed text-muted">
            Until Google Ads is connected, Studio only knows what you enter here. Saving a day again replaces it. If the
            balance cannot cover two more days, the ads are marked paused and you are asked to pause them at Google.
          </p>
        </form>
      )}
      {lines.length === 0 ? (
        <p className="text-sm text-muted">Nothing has been paid yet.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl text-sm shadow-card">
          {lines.map((one) => {
            const out = one.kind === "spend" || one.kind === "fee" || one.kind === "refund" || one.cents < 0;
            return (
              <li key={one.id} className="flex items-center gap-3 px-4 py-2">
                <span className="w-24 shrink-0 text-muted tabular-nums">{one.date}</span>
                <span className="min-w-0 flex-1 truncate">
                  {KIND[one.kind]}
                  {one.note && <span className="text-muted"> · {one.note}</span>}
                </span>
                <span className={cx("tabular-nums", out ? "text-ink-2" : "font-medium text-green-fg")}>
                  {out ? "−" : "+"}
                  {money(Math.abs(one.cents))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted">Add a line by hand</summary>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            line.mutate(undefined);
          }}
        >
          <Segmented
            label="Kind of line"
            value={kind}
            onPick={setKind}
            options={[
              { value: "refund", label: "Money returned to them" },
              { value: "adjust", label: "Correction" },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <Field
              label="Amount"
              hint={kind === "adjust" ? "A minus takes money off the balance." : undefined}
              error={line.problem("cents")}
            >
              <Amount value={amount} onChange={setAmount} />
            </Field>
            <Field label="Why" error={line.problem("note")}>
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" busy={line.isPending} disabled={!amount.trim() || note.trim().length < 3}>
            Add line
          </Button>
        </form>
      </details>
    </Block>
  );
}

function Controls({ ads: a, companyId, name }: { ads: Ads; companyId: string; name: string }) {
  const [ending, setEnding] = useState(false);
  const pause = useAct(() => pauseAds({ data: { companyId } }), { done: "Ads paused" });
  const run = useAct(() => runAds({ data: { companyId } }), { done: "Ads are on" });
  const end = useAct(() => endAds({ data: { companyId } }), { done: "Advertising ended" });
  const status = a.account.status;
  return (
    <Block title="Stop or start">
      <div className="flex flex-wrap items-center gap-2">
        {status === "active" && (
          <Button icon={<Pause />} busy={pause.isPending} onClick={() => pause.mutate(undefined)}>
            Pause the ads
          </Button>
        )}
        {status === "paused" && (
          <Button icon={<Play />} busy={run.isPending} onClick={() => run.mutate(undefined)}>
            Turn the ads back on
          </Button>
        )}
        <Button look="danger" busy={end.isPending} onClick={() => setEnding(true)}>
          End advertising
        </Button>
      </div>
      <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-muted">
        <Clock className="mt-0.5 size-4 shrink-0" />
        {a.connected
          ? "Pausing here pauses the campaigns at Google."
          : "Google Ads is not connected yet: pause or enable the campaigns at Google yourself, then press the button here so Studio agrees with it."}
      </p>
      <Confirm
        open={ending}
        onClose={() => setEnding(false)}
        title={`End advertising for ${name}?`}
        text={`Their monthly bank payment is cancelled in Stripe and the ads are marked off. ${
          a.balance > 0
            ? `${money(a.balance)} of unspent budget is theirs to have back, and a task will ask you to return it. `
            : ""
        }Starting again later is not built yet.`}
        action="End advertising"
        onConfirm={() => end.mutate(undefined)}
      />
    </Block>
  );
}
