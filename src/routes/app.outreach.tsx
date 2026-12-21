import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Copy, ExternalLink, Footprints, Phone, Send, Sparkles, WandSparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { type Lead, LeadFacts, Score } from "~/components/lead.tsx";
import { Top } from "~/components/shell.tsx";
import {
  Avatar,
  Button,
  ButtonLink,
  cx,
  Empty,
  Failed,
  Field,
  Loading,
  Modal,
  Segmented,
  Tag,
  Textarea,
  toast,
  useAct,
} from "~/components/ui.tsx";
import { day, mid } from "~/lib/format.ts";
import { footer } from "~/lib/outreach.ts";
import { load } from "~/lib/queries.ts";
import { draftOutreach, type getQueue, logTouch, sendOutreach, updateProspect } from "~/server/fns.ts";

export const Route = createFileRoute("/app/outreach")({ component: OutreachPage });

type Queue = Awaited<ReturnType<typeof getQueue>>;
const step = (touches: number) => (touches === 0 ? "First email" : `No reply yet, follow-up ${touches}`);

function OutreachPage() {
  const queue = useQuery(load.queue);
  const [picked, setPicked] = useState<string>();
  const [view, setView] = useState<"due" | "waiting">("due");
  const q = queue.data;
  const rows = q?.[view] ?? [];
  const lead = rows.find((r) => r.id === picked) ?? (view === "due" ? rows[0] : undefined);
  return (
    <>
      <Top icon={<Send />} title="Outreach">
        {q && (
          <span className="text-sm text-muted">
            {q.sent} of {q.limit} sent in the last 24 hours
          </span>
        )}
      </Top>
      {queue.isError ? (
        <Failed error={queue.error} />
      ) : !q ? (
        <Loading />
      ) : q.due.length + q.waiting.length === 0 ? (
        <Empty
          icon={<Send />}
          title="No one to contact yet"
          action={
            <ButtonLink look="primary" to="/app/leads">
              Open lead finder
            </ButtonLink>
          }
        >
          Pick the best leads in the lead finder and add them here. You read and send every email yourself.
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div
            className={cx(
              "flex w-full shrink-0 flex-col border-r border-line md:w-72 2xl:w-96",
              picked && "max-md:hidden",
            )}
          >
            <div className="flex h-11 shrink-0 items-center border-b border-line px-3">
              <Segmented
                label="Leads"
                value={view}
                onPick={setView}
                options={(["due", "waiting"] as const).map((key) => ({
                  value: key,
                  label: (
                    <>
                      {key === "due" ? "To contact" : "Waiting"}
                      <span className="text-muted tabular-nums">{q[key].length}</span>
                    </>
                  ),
                }))}
              />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setPicked(r.id)}
                    className={cx(
                      "flex w-full items-center gap-2.5 border-b border-line px-3.5 py-2.5 text-left text-sm",
                      r.id === lead?.id ? "bg-accent-soft" : "hover:bg-sunken",
                    )}
                  >
                    <Avatar name={r.name} size={24} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {view === "due"
                          ? step(r.touches)
                          : `${r.touches >= 3 ? "Set aside" : "Comes back up"} ${mid(day(r.nextTouchAt!))}`}
                      </span>
                    </span>
                    <Score value={r.score} />
                  </button>
                </li>
              ))}
              {rows.length === 0 && (
                <li className="p-8 text-center text-sm text-muted">
                  {view === "due" ? "All done for now." : "No one is waiting."}
                </li>
              )}
            </ul>
          </div>
          {lead ? (
            <div
              className={cx("flex min-w-0 flex-1 max-xl:flex-col max-xl:overflow-y-auto", !picked && "max-md:hidden")}
            >
              <div className="min-w-0 flex-1 xl:overflow-y-auto">
                <button
                  type="button"
                  className="flex items-center gap-1.5 px-4 pt-3 text-sm text-muted md:hidden"
                  onClick={() => setPicked(undefined)}
                >
                  <ArrowLeft className="size-3.5" /> All leads
                </button>
                {view === "due" ? (
                  <Draft key={`${lead.id}-${lead.touches}`} lead={lead} queue={q} />
                ) : (
                  <div className="p-6 text-sm text-muted">
                    You have written {lead.touches} {lead.touches === 1 ? "time" : "times"}. If they reply, it shows in
                    your inbox. With no reply it comes back up here, so you can call, stop by or write again. Nothing is
                    sent by itself.
                  </div>
                )}
              </div>
              <aside className="shrink-0 border-line p-4 max-xl:border-t xl:w-84 xl:overflow-y-auto xl:border-l 2xl:w-104">
                <LeadFacts lead={lead as Lead} claude={q.claude} />
              </aside>
            </div>
          ) : (
            <div className="flex-1 max-md:hidden">
              <Empty icon={<Send />} title={view === "due" ? "All done for now" : "Pick a lead"} />
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Draft({ lead, queue: q }: { lead: Lead; queue: Queue }) {
  // A draft saved before the email was reworded is thrown away.
  const old = !!lead.draftBody?.includes("I build and look after websites");
  const [subject, setSubject] = useState(old ? "" : (lead.draftSubject ?? ""));
  const [body, setBody] = useState(old ? "" : (lead.draftBody ?? ""));
  const [logging, setLogging] = useState<"call" | "visit">();
  const [note, setNote] = useState("");
  // What the text on screen started as: a draft Claude wrote is saved, the standard email is written fresh each time.
  const [saved, setSaved] = useState(!old && !!lead.draftBody);
  const [written, setWritten] = useState(old ? "" : (lead.draftBody ?? ""));
  const write = useAct((claude: boolean) => draftOutreach({ data: { id: lead.id, claude } }), {
    after: (d, claude) => {
      setSubject(d.subject);
      setBody(d.body);
      setWritten(d.body);
      setSaved(claude && q.claude);
    },
  });
  const send = useAct(() => sendOutreach({ data: { id: lead.id, subject, body } }), { done: `Sent to ${lead.email}` });
  const aside = useAct(() => updateProspect({ data: { id: lead.id, values: { status: "not_now" } } }), {
    done: "Set aside",
  });
  const touch = useAct(() => logTouch({ data: { id: lead.id, how: logging!, note } }), {
    done: "Saved. A follow-up comes up in 5 days.",
    after: () => setLogging(undefined),
  });
  const { mutate } = write;
  const blank = !lead.draftBody || old;
  useEffect(() => {
    // Start from a plain draft, never from an empty page.
    if (blank) mutate(false);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id]);

  const blocked = !q.gmail
    ? "Connect Gmail in Settings to send from here."
    : !q.address
      ? "Add your postal address in Settings. It is required on first-contact email."
      : !lead.email
        ? "Add an email address under Contact, or call them."
        : q.sent >= q.limit
          ? "You have reached today's limit."
          : undefined;
  const prototype = lead.companyId ? q.prototypes[lead.companyId] : undefined;
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6 2xl:max-w-3xl 2xl:p-8">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{lead.name}</h2>
        <Tag tone="blue">{step(lead.touches)}</Tag>
        {prototype && (
          <a
            href={`/c/${prototype}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-sm text-accent hover:underline"
          >
            Prototype <ExternalLink className="size-3" />
          </a>
        )}
      </div>
      {!prototype && lead.companyId && lead.touches === 0 && (
        <p className="text-sm text-muted">
          {q.previews[lead.companyId]
            ? "Their prototype is not shared yet, so the email cannot link to it."
            : "No prototype to show them yet."}{" "}
          <Link
            to="/app/companies/$id"
            params={{ id: lead.companyId }}
            search={{ tab: "site" }}
            className="text-accent hover:underline"
          >
            {q.previews[lead.companyId] ? "Open it" : "Make one"}
          </Link>
        </p>
      )}
      <div className="rounded-xl shadow-card">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm">
          <span className="text-muted">To</span>
          {lead.email ?? <span className="text-red-fg">No email address yet</span>}
          {body && (
            <span
              className="ml-auto"
              title={
                body !== written
                  ? "Your changes go out when you send. They are not kept if you leave this page."
                  : saved
                    ? "Claude wrote this one and it is kept until you send it or start over."
                    : "Written from your settings each time you open it."
              }
            >
              <Tag tone={body !== written ? "amber" : saved ? "violet" : "gray"}>
                {body !== written ? "Edited, not saved" : saved ? "Saved draft by Claude" : "Standard email"}
              </Tag>
            </span>
          )}
        </div>
        <input
          aria-label="Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="h-11 w-full border-b border-line bg-transparent px-4 font-medium outline-none"
        />
        <textarea
          aria-label="Message"
          rows={14}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="block w-full resize-y bg-transparent px-4 py-3 leading-relaxed outline-none"
        />
        <p
          className="border-t border-line px-4 py-3 text-sm whitespace-pre-line text-muted"
          title="Added to every outreach email"
        >
          {footer(q.sender, q.address || "Your postal address", q.signature).trim()}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          look="primary"
          icon={<Send />}
          busy={send.isPending}
          disabled={!!blocked || !subject.trim() || !body.trim()}
          onClick={() => send.mutate(undefined)}
        >
          Send email
        </Button>
        {q.claude && (
          <Button icon={<Sparkles />} busy={write.isPending} onClick={() => write.mutate(true)}>
            Write with Claude
          </Button>
        )}
        {/* Throws away a saved draft, Claude's included, for the standard email from your current settings. */}
        <Button icon={<WandSparkles />} busy={write.isPending} onClick={() => write.mutate(false)}>
          Start over
        </Button>
        <Button
          icon={<Copy />}
          onClick={() =>
            void navigator.clipboard
              .writeText(`${body}${footer(q.sender, q.address, q.signature)}`)
              .then(() => toast("Copied"))
          }
        >
          Copy
        </Button>
        <Button icon={<Phone />} onClick={() => setLogging("call")}>
          Log a call
        </Button>
        <Button icon={<Footprints />} onClick={() => setLogging("visit")}>
          Log a visit
        </Button>
        <Button look="ghost" onClick={() => aside.mutate(undefined)}>
          Set aside
        </Button>
      </div>
      {blocked && (
        <p className="rounded-lg bg-amber-bg px-3 py-2.5 text-sm text-amber-fg">
          Sending is off: {blocked}{" "}
          {(!q.gmail || !q.address) && (
            <Link to="/app/settings" className="font-medium underline">
              Open Settings
            </Link>
          )}
        </p>
      )}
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
