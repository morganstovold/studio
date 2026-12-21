import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Footprints, Mail, Phone, Share } from "lucide-react";
import { useState } from "react";

import { ago, day, mid } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { score } from "~/lib/score.ts";
import { logTouch, setPrototype, updateProspect } from "~/server/fns.ts";

import { type Lead, LeadFacts, Score } from "./lead.tsx";
import { MakePrototype, type Prototype, PrototypeJudged, PrototypeState } from "./prototype.tsx";
import { Button, ButtonLink, Field, Modal, Tag, Textarea, toast, useAct } from "./ui.tsx";

/** Whether a lead is yours to act on today, rather than waiting for a reply. */
export const isDue = (lead: { status: string; touches: number; nextTouchAt: number | null }) =>
  lead.status === "queued" ||
  (lead.status === "contacted" && lead.touches < 3 && (lead.nextTouchAt ?? 0) <= Date.now());

/** Whether a company is still being won. */
export const inOutreach = (lead: { status: string } | null | undefined): lead is { status: string } =>
  !!lead && (lead.status === "queued" || lead.status === "contacted");

/**
 * Where winning this company stands, for the side of its page: what is due, the design to show them, and the calls
 * and visits you log. The email itself is written under Emails, like any other.
 */
export function OutreachSide({
  lead,
  designs,
  onWrite,
}: {
  lead: Lead;
  designs: readonly Prototype[];
  onWrite: () => void;
}) {
  const [logging, setLogging] = useState<"call" | "visit">();
  const [note, setNote] = useState("");
  const aside = useAct(() => updateProspect({ data: { id: lead.id, values: { status: "not_now" } } }), {
    done: "Set aside",
  });
  const touch = useAct(() => logTouch({ data: { id: lead.id, how: logging!, note } }), {
    done: "Saved. A follow-up comes up in 5 days.",
    after: () => {
      setLogging(undefined);
      setNote("");
    },
  });
  const due = isDue(lead);
  // The one being shown to them, or failing that the newest.
  const design = designs.find((p) => p.sharedVersion !== null && p.expiresAt > Date.now()) ?? designs[0];
  return (
    <div className="space-y-3 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Tag tone={due ? "amber" : "blue"}>
          {due
            ? lead.touches === 0
              ? "First email to send"
              : `Follow-up ${lead.touches} is due`
            : "Waiting for a reply"}
        </Tag>
        <span className="text-muted">
          {!due && lead.nextTouchAt
            ? `${lead.touches >= 3 ? "Set aside" : "Comes back up"} ${mid(day(lead.nextTouchAt))}`
            : lead.touches > 0 && lead.lastTouchAt
              ? `Last contact ${ago(lead.lastTouchAt)}`
              : ""}
        </span>
      </p>
      {lead.companyId && <Design design={design} companyId={lead.companyId} />}
      <div className="flex flex-wrap gap-2">
        {due && (
          <Button look="primary" icon={<Mail />} onClick={onWrite}>
            {lead.touches === 0 ? "Write the first email" : "Write a follow-up"}
          </Button>
        )}
        <Button icon={<Phone />} onClick={() => setLogging("call")}>
          Log a call
        </Button>
        <Button icon={<Footprints />} onClick={() => setLogging("visit")}>
          Log a visit
        </Button>
        <Button look="ghost" busy={aside.isPending} onClick={() => aside.mutate(undefined)}>
          Set aside
        </Button>
      </div>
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
          {lead.phone && logging === "call" && (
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
    </div>
  );
}

/** The design to show them, and the one step that lets the email link to it. */
function Design({ design: p, companyId }: { design: Prototype | undefined; companyId: string }) {
  const share = useAct((version: number) => setPrototype({ data: { id: p!.id, action: "share", version } }), {
    after: () => toast("Shared. The email now links to it."),
  });
  if (!p?.newest)
    return (
      <div className="space-y-2.5 rounded-lg p-3 shadow-card">
        <p className="text-muted">
          {p ? "Their design is not finished yet." : "No design yet. The first email offers to make one."}
        </p>
        {p ? (
          <ButtonLink to={`/app/prototypes/${p.id}`}>Open the design</ButtonLink>
        ) : (
          <MakePrototype from={{ companyId }}>Make a design</MakePrototype>
        )}
      </div>
    );
  const live = p.sharedVersion !== null && p.expiresAt > Date.now();
  const current = live && p.sharedVersion === p.newest;
  return (
    <div className="space-y-2.5 rounded-lg p-3 shadow-card">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="font-medium">Design, version {p.newest}</span>
        <PrototypeState p={p} />
      </div>
      <PrototypeJudged p={p} />
      <p className="text-muted">
        {current
          ? "They can open it, and the email links to it."
          : live
            ? `They can open version ${p.sharedVersion}. Share version ${p.newest} to show the newer one.`
            : "Only you can see it. Share it and the email links to it."}
      </p>
      <div className="flex flex-wrap gap-2">
        {!current && (
          <Button look="primary" icon={<Share />} busy={share.isPending} onClick={() => share.mutate(p.newest!)}>
            Share version {p.newest}
          </Button>
        )}
        <ButtonLink newTab href={`/c/${p.token}?v=${p.newest}`} icon={<ExternalLink />}>
          Look
        </ButtonLink>
        <ButtonLink to={`/app/prototypes/${p.id}`}>Open</ButtonLink>
      </div>
    </div>
  );
}

/** Why this company scored as it did, kept folded away until you want it. */
export function LeadSide({ lead }: { lead: Lead }) {
  const queue = useQuery(load.queue);
  return (
    <details className="group text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <Score value={score(lead).total} />
        <span className="group-open:hidden">Show the score, website grade and outreach contact</span>
        <span className="hidden group-open:inline">Hide</span>
      </summary>
      <div className="pt-4">
        <LeadFacts lead={lead} claude={queue.data?.claude ?? false} inCompany />
      </div>
    </details>
  );
}
