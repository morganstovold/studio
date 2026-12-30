import { useQuery } from "@tanstack/react-query";
import { Copy, Download, ExternalLink, FileSignature, PenLine, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { fillAgreement, valuesFor } from "~/lib/agreement.ts";
import { day, mid, money } from "~/lib/format.ts";
import {
  dueToday,
  INTRO_MONTHS,
  isIntro,
  isPlan,
  MOST_FREE_MONTHS,
  PLANS,
  priceOf,
  savedEachMonth,
  standard,
  type Terms,
  termsOf,
  type Tone,
} from "~/lib/plans.ts";
import {
  cancelSignedAgreement,
  closeDeal,
  deleteAgreementDraft,
  getAgreementParts,
  type getCompany,
  getPrice,
  recordSigned,
  reopenDeal,
  retryInvoice,
  saveAgreementDraft,
  savePrice,
  saveQuote,
  savePortalNote,
  sendAgreement,
  setPortal,
  withdraw,
} from "~/server/fns.ts";

import { AgreementEditor } from "./agreement.tsx";
import { Block, copy } from "./site.tsx";
import {
  Amount,
  Button,
  ButtonLink,
  Checkbox,
  Confirm,
  DayPick,
  Failed,
  Field,
  FilePick,
  Hint,
  Input,
  Leaving,
  Loading,
  Modal,
  Pick,
  Segmented,
  Tag,
  Textarea,
  Toggle,
  TextButton,
  useAct,
} from "./ui.tsx";

type Company = Awaited<ReturnType<typeof getCompany>>;

export const BILL: Record<string, [string, Tone]> = {
  sent: ["Waiting for them", "amber"],
  signed: ["Signed", "green"],
  accepted: ["Accepted", "blue"],
  paid: ["Paid", "green"],
  withdrawn: ["Withdrawn", "gray"],
  draft: ["Draft", "gray"],
  open: ["Not paid yet", "amber"],
  void: ["Cancelled", "gray"],
  uncollectible: ["Written off", "red"],
  active: ["Active", "green"],
  trialing: ["Trial", "blue"],
  past_due: ["Payment failed", "red"],
  unpaid: ["Unpaid", "red"],
  canceled: ["Ended", "gray"],
  incomplete: ["Not finished", "amber"],
  incomplete_expired: ["Not finished", "gray"],
  paused: ["Paused", "gray"],
};
export const BillTag = ({ status }: { status: string }) => (
  <Tag tone={BILL[status]?.[1] ?? "gray"}>{BILL[status]?.[0] ?? status}</Tag>
);
export const quoteTotal = (items: readonly { cents: number }[]) => items.reduce((sum, i) => sum + i.cents, 0);

export function BillingTab({ record: r }: { record: Company }) {
  const c = r.company;
  const [agreement, setAgreement] = useState<"new" | Draft>();
  const drop = useAct((id: string) => deleteAgreementDraft({ data: { id } }), { done: "Draft deleted" });
  const [signing, setSigning] = useState<{ id: string; title: string }>();
  const [quote, setQuote] = useState(false);
  const [pricing, setPricing] = useState(false);
  const waiting = c.firstChargeAt && c.firstChargeAt > Date.now() ? c.firstChargeAt : null;
  const price = useQuery({ queryKey: ["price", c.id], queryFn: () => getPrice({ data: { companyId: c.id } }) });
  const offer = price.data?.offer;
  const signed = price.data?.signed;
  const [closing, setClosing] = useState(false);
  const portal = useAct((on: boolean) => setPortal({ data: { id: c.id, on } }), { done: "Saved" });
  const undo = useAct((input: { table: "quotes" | "agreements"; id: string }) => withdraw({ data: input }), {
    done: "Withdrawn",
  });
  const cancel = useAct((id: string) => cancelSignedAgreement({ data: { id } }), { done: "Agreement cancelled" });
  const [cancelling, setCancelling] = useState<string>();
  const [losing, setLosing] = useState(false);
  const reopen = useAct(() => reopenDeal({ data: { companyId: c.id } }), { done: "Deal reopened" });
  // The newest of the three marks where the deal stands: they said no, you closed it, or it was opened again.
  const ended = r.events.find((e) => e.kind === "declined" || e.kind === "lost" || e.kind === "reopened");
  const invoice = useAct((id: string) => retryInvoice({ data: { id } }), { done: "Invoice sent" });
  const row = "flex items-center gap-3 px-4 py-3 text-sm";
  return (
    <>
      <Block
        title="Client page"
        action={
          r.portalUrl ? (
            <div className="flex gap-2">
              <Button icon={<Copy />} onClick={() => copy(r.portalUrl!, "Link copied")}>
                Copy link
              </Button>
              <ButtonLink newTab href={r.portalUrl} icon={<ExternalLink />}>
                Open
              </ButtonLink>
            </div>
          ) : (
            <Button onClick={() => portal.mutate(true)}>Switch on</Button>
          )
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          One private link where {c.name} can see their new site, sign the agreement, pay, and ask for changes.{" "}
          {r.portalUrl && (
            <TextButton tone="ink" line onClick={() => setClosing(true)}>
              Switch off this link
            </TextButton>
          )}
        </p>
        {r.portalUrl && <PortalNote key={c.id} id={c.id} saved={r.portalNote} name={c.name} />}
      </Block>
      <Block
        title="Price"
        action={!c.subscriptionStatus && offer && <Button onClick={() => setPricing(true)}>Change price</Button>}
      >
        {!offer ? (
          <Loading />
        ) : c.subscriptionStatus ? (
          <div className="space-y-1 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{termsOf(signed ?? offer)}</span>
              {c.introEndsAt ? (
                <Tag tone="blue">Free until {day(c.introEndsAt)}</Tag>
              ) : (
                <BillTag status={c.subscriptionStatus} />
              )}
              {waiting && <Tag tone="green">First charge {day(waiting)}</Tag>}
            </p>
            <p className="text-muted">
              {c.introEndsAt
                ? `They are in their free introductory months and have not added a card. Each month Stripe sends an invoice at the full price with the same amount taken off. The plan ends on ${day(c.introEndsAt)} unless they choose to continue on their client page.`
                : waiting
                  ? `They added a card during their free months, so the plan carries on. Their card is first charged on ${day(waiting)}.`
                  : "This is what they pay. To change it, change their subscription in Stripe."}
            </p>
          </div>
        ) : (
          <div className="space-y-1 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{termsOf(offer)}</span>
              {savedEachMonth(offer) > 0 && (
                <Tag tone="green">{money(savedEachMonth(offer))} a month below standard</Tag>
              )}
            </p>
            {offer.note && <p className="text-ink-2">{offer.note}</p>}
            <p className="text-muted">
              {signed && termsOf(signed) !== termsOf(offer)
                ? `They signed for ${termsOf(signed)}. A different price needs a new agreement.`
                : "Your offer to them. It goes into the next agreement, and they pay it on their client page once they have signed."}
            </p>
          </div>
        )}
      </Block>
      <Block
        title="Agreements"
        action={
          <Button icon={<FileSignature />} onClick={() => setAgreement("new")}>
            New agreement
          </Button>
        }
      >
        {r.agreements.length === 0 ? (
          <p className="text-sm text-muted">Nothing sent yet. They need to sign before they can pay.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl shadow-card">
            {r.agreements.map((a) => (
              <li key={a.id} className={row}>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{a.title}</span>
                  <span className="block text-xs text-muted">
                    {a.signedAt
                      ? `Signed by ${a.signerName}${a.signerEmail ? ` (${a.signerEmail})` : ""}, ${day(a.signedAt)}`
                      : `Added ${mid(day(a.createdAt))}`}
                    , version {a.version}
                  </span>
                </span>
                <BillTag status={a.status} />
                {a.status === "draft" && (
                  <>
                    <Button onClick={() => setAgreement(a)}>Edit</Button>
                    <Button
                      look="ghost"
                      aria-label="Delete draft"
                      icon={<Trash2 />}
                      onClick={() => drop.mutate(a.id)}
                    />
                  </>
                )}
                {a.status === "sent" && (
                  <Button icon={<PenLine />} onClick={() => setSigning(a)}>
                    Record signed copy
                  </Button>
                )}
                {(a.status === "signed" || a.status === "sent") && (
                  <Hint label={a.status === "signed" ? "Download signed agreement" : "Download a copy to print"}>
                    <a
                      href={`/api/agreement/${a.id}`}
                      aria-label={a.status === "signed" ? "Download signed agreement" : "Download a copy to print"}
                      className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-ink"
                    >
                      <Download className="size-4" />
                    </a>
                  </Hint>
                )}
                {a.status === "sent" && (
                  <Button look="ghost" onClick={() => undo.mutate({ table: "agreements", id: a.id })}>
                    Withdraw
                  </Button>
                )}
                {a.status === "signed" && !c.subscriptionId && (
                  <Button look="ghost" onClick={() => setCancelling(a.id)}>
                    Cancel
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Block
        title="Extra work"
        action={
          <Button icon={<Plus />} onClick={() => setQuote(true)}>
            New quote
          </Button>
        }
      >
        {r.quotes.length === 0 ? (
          <p className="text-sm text-muted">
            A one-off price for work outside the plan, such as a redesign or a new feature. They accept it on their
            client page, then you send the invoice.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-xl shadow-card">
            {r.quotes.map((q) => (
              <li key={q.id} className={row}>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{q.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {q.acceptedBy ? `Accepted by ${q.acceptedBy}` : q.items.map((i) => i.label).join(", ")}
                  </span>
                </span>
                <span className="tabular-nums">{money(quoteTotal(q.items))}</span>
                <BillTag status={q.status} />
                {q.status === "sent" && (
                  <Button look="ghost" onClick={() => undo.mutate({ table: "quotes", id: q.id })}>
                    Withdraw
                  </Button>
                )}
                {q.status === "accepted" && !q.stripeInvoiceId && (
                  <Button busy={invoice.isPending} onClick={() => invoice.mutate(q.id)}>
                    Send invoice
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Block title="Invoices">
        {r.invoices.length === 0 ? (
          <p className="text-sm text-muted">Stripe invoices appear here.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl shadow-card">
            {r.invoices.map((i) => (
              <li key={i.id} className={row}>
                <span className="min-w-0 flex-1">
                  {i.url ? (
                    <a href={i.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                      {i.number ?? "Invoice"}
                    </a>
                  ) : (
                    <span className="font-medium">{i.number ?? "Invoice"}</span>
                  )}
                  <span className="block text-xs text-muted">{day(i.createdAt)}</span>
                </span>
                <span className="tabular-nums">
                  {i.fullCents !== null && i.fullCents > i.cents && (
                    <s className="mr-2 text-muted">{money(i.fullCents)}</s>
                  )}
                  {money(i.cents)}
                </span>
                <BillTag status={i.status} />
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Leaving>
        {signing && <RecordSigned agreement={signing} people={r.people} onClose={() => setSigning(undefined)} />}
      </Leaving>
      <Leaving>
        {agreement && (
          <AgreementModal
            companyId={c.id}
            draft={agreement === "new" ? undefined : agreement}
            onClose={() => setAgreement(undefined)}
          />
        )}
      </Leaving>
      <Leaving>{quote && <QuoteModal companyId={c.id} onClose={() => setQuote(false)} />}</Leaving>
      <Leaving>
        {pricing && offer && <PriceModal companyId={c.id} offer={offer} onClose={() => setPricing(false)} />}
      </Leaving>
      {!c.subscriptionStatus && (
        <Block
          title="End this deal"
          action={
            ended?.kind === "declined" ? (
              // After a no, both ways on are offered: the text below names both.
              <span className="flex gap-2">
                <Button busy={reopen.isPending} onClick={() => reopen.mutate(undefined)}>
                  Reopen deal
                </Button>
                <Button look="danger" onClick={() => setLosing(true)}>
                  Mark as lost
                </Button>
              </span>
            ) : ended && ended.kind !== "reopened" ? (
              <Button busy={reopen.isPending} onClick={() => reopen.mutate(undefined)}>
                Reopen deal
              </Button>
            ) : (
              <Button look="danger" onClick={() => setLosing(true)}>
                Mark as lost
              </Button>
            )
          }
        >
          <p className="text-sm leading-relaxed text-muted">
            {ended?.kind === "declined" ? (
              <>
                <span className="font-medium text-ink">{c.name} said no</span>
                {ended.detail ? `: “${ended.detail}”` : "."} {mid(day(ended.createdAt))}. Their page still opens. Mark
                it as lost to switch everything off, or reopen it if you talk them round.
              </>
            ) : ended?.kind === "lost" ? (
              <>
                <span className="font-medium text-ink">Closed as lost</span>
                {ended.detail ? `: ${ended.detail}` : "."} {mid(day(ended.createdAt))}. Reopening puts the deal back in
                Talking. You would switch their page on and share the design again yourself.
              </>
            ) : (
              "To change a deal instead, change the price above, withdraw the agreement and send a new one. Marking it as lost takes everything back in one step."
            )}
          </p>
        </Block>
      )}
      <Leaving>{losing && <Lost id={c.id} name={c.name} onClose={() => setLosing(false)} />}</Leaving>
      <Confirm
        open={!!cancelling}
        onClose={() => setCancelling(undefined)}
        title="Cancel this signed agreement?"
        text="They signed it but have not paid. Cancelling lets you send a changed agreement in its place. The signed copy stays in the timeline as cancelled."
        action="Cancel agreement"
        onConfirm={() => cancelling && cancel.mutate(cancelling)}
      />
      <Confirm
        open={closing}
        onClose={() => setClosing(false)}
        title="Switch off this link?"
        text="The current link stops working for good. Switching the page on again makes a new link, which you would need to send them."
        action="Switch off"
        onConfirm={() => portal.mutate(false)}
      />
    </>
  );
}

type Draft = Company["agreements"][number];

function AgreementModal({
  companyId,
  draft,
  onClose,
}: {
  companyId: string;
  draft: Draft | undefined;
  onClose: () => void;
}) {
  const parts = useQuery({
    queryKey: ["agreement", companyId],
    queryFn: () => getAgreementParts({ data: { companyId } }),
  });
  const [typed, setTyped] = useState(draft?.body);
  const [checked, setChecked] = useState(false);
  const p = parts.data;
  const plan = p?.terms.plan ?? draft?.plan ?? "managed";
  const body = typed ?? p?.template.body ?? "";
  const changed = !!p && body.trim() !== p.template.body.trim();
  const input = { id: draft?.id ?? null, companyId, plan, body };
  const keep = useAct(() => saveAgreementDraft({ data: input }), { done: "Draft saved", after: onClose });
  const send = useAct(() => sendAgreement({ data: { ...input, changesAccepted: checked } }), {
    done: "Ready on their client page",
    after: onClose,
  });
  const values = p ? valuesFor(p.party, p.terms) : undefined;
  const filled = values && fillAgreement(body, values);
  const complete = filled && filled.missing.length + filled.unknown.length === 0;
  return (
    <Modal
      open
      wide="full"
      onClose={onClose}
      title={draft ? "Edit agreement" : "New agreement"}
      footer={
        <>
          {changed && (
            <div className="mr-auto flex items-center gap-2.5 pl-2 text-sm">
              <Checkbox on={checked} onChange={setChecked} label="I checked the changes" />
              <span className="text-ink-2">This differs from your standard wording. I have checked the changes.</span>
            </div>
          )}
          <Button busy={keep.isPending} disabled={!p} onClick={() => keep.mutate(undefined)}>
            Save draft
          </Button>
          <Button
            look="primary"
            busy={send.isPending}
            disabled={!p || !complete || (changed && !checked)}
            onClick={() => send.mutate(undefined)}
          >
            Put on client page
          </Button>
        </>
      }
    >
      {parts.isError ? (
        <Failed error={parts.error} />
      ) : !p || !values ? (
        <Loading />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm">
              <span className="text-muted">Price </span>
              <span className="font-medium">{termsOf(p.terms)}</span>
              <span className="text-muted">. To change it, close this and use Change price.</span>
            </p>
            {changed && (
              <Button look="ghost" onClick={() => setTyped(p.template.body)}>
                Back to standard wording
              </Button>
            )}
          </div>
          <AgreementEditor body={body} values={values} onChange={setTyped} />
          <p className="mt-2 text-sm text-muted">
            Changes here are only for this client. Nothing is emailed: send them the client page link yourself.
          </p>
        </>
      )}
    </Modal>
  );
}

const dollars = (text: string) => Math.round(Number(text) * 100);
const asDollars = (cents: number) => String(cents / 100);

function PriceModal({ companyId, offer, onClose }: { companyId: string; offer: Terms; onClose: () => void }) {
  const [plan, setPlan] = useState(offer.plan);
  const [yearly, setYearly] = useState(offer.yearly);
  const [price, setPrice] = useState(asDollars(offer.price));
  const [setup, setSetup] = useState(asDollars(offer.setup));
  const [freeMonths, setFreeMonths] = useState(offer.freeMonths);
  const [intro, setIntro] = useState(offer.intro);
  const [note, setNote] = useState(offer.note ?? "");
  const usual = standard(plan, yearly);
  const now: Terms = {
    plan,
    yearly,
    price: dollars(price),
    // The introductory offer waives the setup fee, whatever was typed before it was switched on.
    setup: intro ? 0 : dollars(setup),
    freeMonths,
    intro,
    note,
  };
  /** The offer made to a founding client: free months with no card, no setup fee, billed each month. */
  const offerIntro = (on: boolean) => {
    setIntro(on);
    if (!on) return setSetup(asDollars(usual.setup));
    if (yearly) move(plan, false);
    if (freeMonths === 0) setFreeMonths(INTRO_MONTHS);
  };
  const valid = now.price >= 100 && now.setup >= 0 && Number.isFinite(now.price) && Number.isFinite(now.setup);
  const save = useAct(() => savePrice({ data: { companyId, ...now, note: note.trim() || null } }), {
    done: "Price saved",
    after: onClose,
  });
  /** A new plan or period starts from its standard price, keeping the same share off. */
  const move = (toPlan: typeof plan, toYearly: boolean) => {
    const share = dollars(price) / usual.price;
    const next = standard(toPlan, toYearly);
    setPrice(asDollars(Math.round((next.price * (Number.isFinite(share) && share > 0 ? share : 1)) / 100) * 100));
    if (toPlan !== plan) setSetup(asDollars(next.setup));
    setPlan(toPlan);
    setYearly(toYearly);
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Price for this client"
      footer={
        <>
          <Button
            look="ghost"
            className="mr-auto"
            onClick={() => {
              setPrice(asDollars(usual.price));
              setSetup(asDollars(usual.setup));
              setFreeMonths(0);
              setIntro(false);
            }}
          >
            Back to standard
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" busy={save.isPending} disabled={!valid} onClick={() => save.mutate(undefined)}>
            Save price
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Plan" hint={PLANS[plan].includes} error={save.problem("plan")}>
            <Pick
              plain
              label="Plan"
              value={plan}
              options={Object.entries(PLANS).map(([value, x]) => ({
                value,
                label: `${x.label}, usually ${money(x.monthly)} a month`,
              }))}
              onPick={(value) => isPlan(value) && move(value, yearly)}
            />
          </Field>
          <Field
            label="They pay"
            hint="A year at once costs ten months, so two are free."
            error={save.problem("yearly")}
          >
            <Segmented
              label="They pay"
              value={yearly ? "year" : "month"}
              options={[
                { value: "month", label: "Each month" },
                { value: "year", label: "Each year" },
              ]}
              onPick={(value) => {
                if (value === "year") setIntro(false);
                move(plan, value === "year");
              }}
            />
          </Field>
          <Field
            label={yearly ? "Price each year" : "Price each month"}
            hint={`Standard is ${money(usual.price)}.`}
            error={save.problem("price")}
          >
            <Amount whole min={1} value={price} onChange={setPrice} />
          </Field>
          <Field
            label="Setup, paid once"
            hint={
              intro
                ? `Waived by the introductory offer. Their first bill shows ${money(PLANS[plan].setup)} taken off.`
                : `Standard is ${money(usual.setup)}. Enter 0 to waive it.`
            }
            error={save.problem("setup")}
          >
            <Amount whole disabled={intro} value={intro ? "0" : setup} onChange={setSetup} />
          </Field>
          <Field
            label="Free months at the start"
            hint={
              intro
                ? "No card is asked for. The plan ends with the free months unless they choose to continue."
                : "They give their card when they sign up and are charged after."
            }
            error={save.problem("freeMonths")}
          >
            <Pick
              plain
              label="Free months at the start"
              value={String(freeMonths)}
              options={Array.from({ length: MOST_FREE_MONTHS + 1 }, (_, n) => ({
                value: String(n),
                label: n === 0 ? "None" : `${n} ${n === 1 ? "month" : "months"}`,
              }))}
              onPick={(value) => {
                setFreeMonths(Number(value));
                if (Number(value) === 0) setIntro(false);
              }}
            />
          </Field>
          <div className="flex items-start gap-3 text-sm sm:col-span-2">
            <Toggle label="Introductory offer" on={intro} onChange={offerIntro} />
            <span>
              Introductory offer
              <span className="block text-xs leading-relaxed text-muted">
                For a founding client. The free months need no card, the setup fee is waived, and they can leave at any
                time during them. Each free month is billed at the full price with the same amount taken off, and the
                agreement gains a paragraph that says all this.
              </span>
            </span>
          </div>
          <Field label="Why this price" hint="Only you see this." error={save.problem("note")}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="First client in Benicia" />
          </Field>
        </div>
        {valid && (
          <p className="rounded-lg bg-sunken px-3 py-2.5 text-sm">
            They pay <span className="font-medium">{money(dueToday(now))}</span> the day they sign up, then{" "}
            <span className="font-medium">{priceOf({ ...now, freeMonths: 0 })}</span>
            {freeMonths > 0 && ` after ${freeMonths} free ${freeMonths === 1 ? "month" : "months"}`}
            {isIntro(now) && ", if they choose to continue"}.
          </p>
        )}
      </div>
    </Modal>
  );
}

function QuoteModal({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [amount, setAmount] = useState("");
  const [agreed, setAgreed] = useState(false);
  const cents = dollars(amount);
  const save = useAct(
    () => saveQuote({ data: { companyId, title, scope, agreed, items: [{ label: title.trim(), cents }] } }),
    {
      done: agreed ? "Saved. Send the invoice when you are ready." : "Quote ready on their client page",
      after: onClose,
    },
  );
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Price for extra work"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look="primary"
            busy={save.isPending}
            disabled={!title.trim() || !(cents > 0)}
            onClick={() => save.mutate(undefined)}
          >
            {agreed ? "Save" : "Put on client page"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="What it is" error={save.problem("title")}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event registration page" />
        </Field>
        <Field label="What is included" hint="They read this before they accept." error={save.problem("scope")}>
          <Textarea rows={4} value={scope} onChange={(e) => setScope(e.target.value)} />
        </Field>
        <Field label="Price" hint="One price for the whole job, charged once." error={save.problem("cents")}>
          <Amount whole className="w-40!" value={amount} onChange={setAmount} />
        </Field>
        <div className="flex items-center gap-2.5 text-sm">
          <Checkbox on={agreed} onChange={setAgreed} label="They already agreed" />
          They already agreed to this price, so do not ask them again on the client page.
        </div>
      </div>
    </Modal>
  );
}

/** Your own words to one client, shown at the top of their page so it reads as coming from you. */
function PortalNote({ id, saved, name }: { id: string; saved: string; name: string }) {
  const [note, setNote] = useState(saved);
  const save = useAct(() => savePortalNote({ data: { id, note } }), { done: "Note saved" });
  return (
    <form
      className="mt-4 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <Field
        label="A note from you"
        hint={`Shown at the top of their page, signed with your name. Write it the way you would say it to ${name} in person: what you noticed about them, and why you made this.`}
        error={save.problem("note")}
      >
        <Textarea rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button type="submit" busy={save.isPending} disabled={note.trim() === saved.trim()}>
        Save note
      </Button>
    </form>
  );
}

/** Ends a deal, with a reason you will want when you look back at why deals were lost. */
function Lost({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const close = useAct(() => closeDeal({ data: { companyId: id, reason } }), {
    done: "Deal closed as lost",
    after: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Mark ${name} as lost?`}
      footer={
        <>
          <Button onClick={onClose}>Keep the deal</Button>
          <Button look="danger" busy={close.isPending} onClick={() => close.mutate(undefined)}>
            Mark as lost
          </Button>
        </>
      }
    >
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-2">
        <li>The deal moves to Not now.</li>
        <li>Agreements and quotes waiting on them are withdrawn, and unsent drafts are deleted.</li>
        <li>An agreement they signed but never paid for is cancelled.</li>
        <li>Their client page link stops working, and your note to them is removed.</li>
        <li>The company, its notes, its sites and its timeline all stay.</li>
      </ul>
      <Field
        label="Why was it lost?"
        hint="Only you see this. Price, timing, went with someone else, no reply."
        error={close.problem("reason")}
      >
        <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

/** For an agreement signed on paper or sent back by email: who signed, when, and their copy if you have it. */
function RecordSigned({
  agreement,
  people,
  onClose,
}: {
  agreement: { id: string; title: string };
  people: readonly { name: string; email: string | null }[];
  onClose: () => void;
}) {
  const [name, setName] = useState(people[0]?.name ?? "");
  const [email, setEmail] = useState(people[0]?.email ?? "");
  const [on, setOn] = useState(() =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10),
  );
  const [file, setFile] = useState<File>();
  const save = useAct(
    async () => {
      if (file && file.size > 10_000_000) throw new Error("Keep the signed copy under 10 MB.");
      let data = "";
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let at = 0; at < bytes.length; at += 0x8000)
          binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
        data = btoa(binary);
      }
      return recordSigned({
        data: {
          id: agreement.id,
          name,
          email: email.trim(),
          on,
          ...(file ? { file: { type: file.type as "application/pdf", data } } : {}),
        },
      });
    },
    { done: "Recorded as signed", after: onClose },
  );
  return (
    <Modal open onClose={onClose} title="Record a signed copy">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <p className="text-sm leading-relaxed text-muted">
          For “{agreement.title}” signed on paper or sent back by email. It counts the same as signing on their page:
          they can then pay, and the text can no longer change.
        </p>
        <Field label="Who signed" error={save.problem("name")}>
          <Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Their email (optional)" error={save.problem("email")}>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Date signed" error={save.problem("on")}>
            <DayPick past label="Date signed" value={on || null} onPick={(day) => setOn(day ?? "")} />
          </Field>
        </div>
        <Field
          label="Their signed copy (PDF, JPEG or PNG)"
          error={save.problem("file") || save.problem("type") || save.problem("data")}
        >
          <FilePick
            label="Choose file"
            accept="application/pdf,image/jpeg,image/png"
            value={file ?? null}
            onPick={(next) => setFile(next ?? undefined)}
          />
        </Field>
        {!file && (
          <p className="text-sm text-muted">
            Without a file, Studio writes its own record saying who signed, when, and that you entered it.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={save.isPending}>
            Record as signed
          </Button>
        </div>
      </form>
    </Modal>
  );
}
