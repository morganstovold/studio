import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { ago, day, mid } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { score } from "~/lib/score.ts";
import { logTouch, setOutreach, setPrototype } from "~/server/fns.ts";

import { type Lead, LeadFacts, Score } from "./lead.tsx";
import { MakePrototype, type Prototype, PrototypeJudged, PrototypeState } from "./prototype.tsx";
import { Button, Field, Modal, Tag, Textarea, toast, useAct } from "./ui.tsx";

/** Where winning one company stands, taken from the company itself. `id` is the company's. */
export interface Winning {
  readonly id: string;
  /** queued, contacted, replied or not_now. Empty when the company is not being won by outreach. */
  readonly outreach: string | null;
  readonly touches: number;
  readonly lastTouchAt: number | null;
  readonly nextTouchAt: number | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly contactName: string | null;
  /** A draft Claude wrote, kept until it is sent. */
  readonly draftSubject: string | null;
  readonly draftBody: string | null;
}

/** Whether a company is yours to act on today, rather than waiting for a reply. */
export const isDue = (c: { outreach: string | null; touches: number; nextTouchAt: number | null }) =>
  c.outreach === "queued" || (c.outreach === "contacted" && c.touches < 3 && (c.nextTouchAt ?? 0) <= Date.now());

/** Whether a company is still being won. */
export const inOutreach = (c: { outreach: string | null } | null | undefined): boolean =>
  !!c && (c.outreach === "queued" || c.outreach === "contacted");

/** Whether you set this company aside: nothing is due, and it stays that way until you put it back. */
export const setAside = (c: { outreach: string | null } | null | undefined): boolean => c?.outreach === "not_now";

/**
 * Logging a call or a visit, and setting a company aside. The company page offers these from its own menu, so this
 * hands back the actions and the one dialog they need.
 */
export function useTouches(lead: Winning | null) {
  const [logging, setLogging] = useState<"call" | "visit">();
  const [note, setNote] = useState("");
  const id = lead?.id ?? "";
  const aside = useAct(() => setOutreach({ data: { companyId: id, state: "not_now" } }), { done: "Set aside" });
  const touch = useAct(() => logTouch({ data: { id, how: logging!, note } }), {
    done: "Saved. A follow-up comes up in 5 days.",
    after: () => {
      setLogging(undefined);
      setNote("");
    },
  });
  return {
    log: setLogging,
    setAside: () => aside.mutate(undefined),
    modal: (
      <Modal
        open={!!logging}
        onClose={() => setLogging(undefined)}
        title={logging === "visit" ? "Log a visit" : "Log a call"}
        footer={
          <Button look="primary" busy={touch.isPending} onClick={() => touch.mutate(undefined)}>
            Save
          </Button>
        }
      >
        <div className="space-y-4">
          {lead?.phone && logging === "call" && (
            <p className="text-sm">
              Phone:{" "}
              <a className="text-accent" href={`tel:${lead.phone}`}>
                {lead.phone}
              </a>
            </p>
          )}
          <Field label="What happened?">
            <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Modal>
    ),
  };
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid min-h-9 grid-cols-[7.5rem_1fr] items-center gap-2 text-sm">
    <span className="text-muted">{label}</span>
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">{children}</div>
  </div>
);
const ACTION = "text-accent hover:underline disabled:opacity-50";

/**
 * Where winning this company stands, as a few quiet rows beside its details: what is due, the design, and whether
 * they can open it. The email is written under Emails; calls and visits are logged from the page's menu.
 */
export function OutreachSide({ lead, designs }: { lead: Winning; designs: readonly Prototype[] }) {
  const aside = setAside(lead);
  const due = !aside && isDue(lead);
  const back = useAct(() => setOutreach({ data: { companyId: lead.id, state: "queued" } }), {
    done: "Back in outreach",
  });
  // The one being shown to them, or failing that the newest.
  const p = designs.find((one) => one.sharedVersion !== null && one.expiresAt > Date.now()) ?? designs[0];
  const share = useAct((version: number) => setPrototype({ data: { id: p!.id, action: "share", version } }), {
    after: () => toast("Shared. The email now links to it."),
  });
  const live = !!p && p.sharedVersion !== null && p.expiresAt > Date.now();
  const when =
    !due && lead.nextTouchAt
      ? `${lead.touches >= 3 ? "Set aside" : "Comes back up"} ${mid(day(lead.nextTouchAt))}`
      : lead.touches > 0 && lead.lastTouchAt
        ? ago(lead.lastTouchAt)
        : null;
  return (
    <>
      <Row label="Next step">
        {aside ? (
          <>
            <Tag>Set aside</Tag>
            <button type="button" className={ACTION} disabled={back.isPending} onClick={() => back.mutate(undefined)}>
              Put back
            </button>
          </>
        ) : (
          <Tag tone={due ? "amber" : "blue"}>
            {due
              ? !lead.email
                ? "Find an email, or call"
                : lead.touches === 0
                  ? "Send the first email"
                  : `Send follow-up ${lead.touches}`
              : "Waiting for a reply"}
          </Tag>
        )}
      </Row>
      {when && <Row label={due ? "Last contact" : "Until"}>{when}</Row>}
      <Row label="Design">
        {p?.newest ? (
          <>
            <Link to="/app/prototypes/$id" params={{ id: p.id }} className="hover:underline">
              Version {p.newest}
            </Link>
            <PrototypeState p={p} />
          </>
        ) : p ? (
          <Link to="/app/prototypes/$id" params={{ id: p.id }} className={ACTION}>
            Not finished, open it
          </Link>
        ) : (
          <>
            <span className="text-muted">None yet</span>
            <MakePrototype look="ghost" from={{ companyId: lead.id }}>
              Make one
            </MakePrototype>
          </>
        )}
      </Row>
      {p?.newest && (
        <>
          <Row label="Judging">
            <PrototypeJudged p={p} />
          </Row>
          <Row label="Preview">
            {live ? (
              <a href={`/c/${p.token}`} target="_blank" rel="noreferrer" className="hover:underline">
                They can open version {p.sharedVersion}
              </a>
            ) : (
              <span className="text-muted">Only you can see it</span>
            )}
            {(!live || p.sharedVersion !== p.newest) && (
              <button
                type="button"
                className={ACTION}
                disabled={share.isPending}
                onClick={() => share.mutate(p.newest!)}
              >
                Share version {p.newest}
              </button>
            )}
          </Row>
        </>
      )}
    </>
  );
}

/** Why this company scored as it did, kept folded away until you want it. */
export function LeadSide({ lead }: { lead: Lead }) {
  const queue = useQuery(load.queue);
  return (
    <details className="group text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <Score value={score(lead).total} />
        <span className="group-open:hidden">Show the score and website grade</span>
        <span className="hidden group-open:inline">Hide</span>
      </summary>
      <div className="pt-4">
        <LeadFacts lead={lead} claude={queue.data?.claude ?? false} inCompany />
      </div>
    </details>
  );
}
