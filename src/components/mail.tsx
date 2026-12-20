import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Building2, Download, MailOpen, Send, Sparkles, Wrench } from "lucide-react";
import { useEffect, useState } from "react";

import { draftReply, getThread, sendEmail, updateThread } from "~/server/fns.ts";

import { CompanyPicker, CreateRecord } from "./create.tsx";
import { Avatar, Button, cx, Failed, Field, Input, Leaving, Loading, Modal, Popover, Textarea, useAct } from "./ui.tsx";

export function Compose({
  to,
  people,
  onClose,
}: {
  to?: string;
  people: readonly { name: string; email: string | null }[];
  onClose: () => void;
}) {
  const known = people.filter((p) => p.email);
  const [v, setV] = useState({ to: to ?? known[0]?.email ?? "", subject: "", body: "" });
  const send = useAct(() => sendEmail({ data: v }), { done: "Email sent", after: onClose });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((now) => ({ ...now, [key]: e.target.value }));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="New email"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look="primary"
            icon={<Send />}
            busy={send.isPending}
            disabled={!v.to.trim() || !v.subject.trim() || !v.body.trim()}
            onClick={() => send.mutate(undefined)}
          >
            Send
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="To">
          <Input type="email" list="known-people" value={v.to} onChange={set("to")} />
          <datalist id="known-people">
            {known.map((p) => (
              <option key={p.email} value={p.email!}>
                {p.name}
              </option>
            ))}
          </datalist>
        </Field>
        <Field label="Subject">
          <Input value={v.subject} onChange={set("subject")} />
        </Field>
        <Field label="Message">
          <Textarea rows={12} value={v.body} onChange={set("body")} />
        </Field>
      </div>
    </Modal>
  );
}

/** Everything above the quoted history, so each message shows only what is new. */
function split(body: string): [string, string] {
  const at = body.search(
    /\n\s*(?:On [^\n]{5,200}(?:\n[^\n]{0,100})?wrote:|-{2,}\s*Original Message|_{10,}\s*\n\s*From:)/i,
  );
  return at > 0 ? [body.slice(0, at).trim(), body.slice(at).trim()] : [body.trim(), ""];
}

export function ThreadView({ id, hideCompany }: { id: string; hideCompany?: boolean }) {
  const thread = useQuery({
    queryKey: ["thread", id],
    queryFn: () => getThread({ data: { id } }),
    refetchInterval: 30_000,
  });
  const [body, setBody] = useState("");
  const [wishes, setWishes] = useState("");
  const [change, setChange] = useState(false);
  const mark = useAct((values: { unread?: boolean; companyId?: string | null }) =>
    updateThread({ data: { id, ...values } }),
  );
  const send = useAct(
    (input: { to: string; subject: string }) => sendEmail({ data: { ...input, body, threadId: id } }),
    { done: "Reply sent", after: () => setBody("") },
  );
  const draft = useAct(() => draftReply({ data: { threadId: id, wishes } }), { after: (out) => setBody(out.body) });

  const unread = thread.data?.unread;
  const { mutate } = mark;
  useEffect(() => setBody(""), [id]);
  useEffect(() => {
    if (unread) mutate({ unread: false });
    // Only when it is opened or a reply arrives while it is open, so "Mark unread" can stick.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, thread.data?.messages.length]);

  if (thread.isError) return <Failed error={thread.error} />;
  if (!thread.data) return <Loading />;
  const t = thread.data;
  const incoming = t.messages.findLast((m) => m.direction === "in");
  const last = t.messages.at(-1);
  const to = incoming?.fromEmail ?? last?.toEmails.split(",")[0]?.trim() ?? "";
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line px-5 pt-4 pb-3 md:px-6">
        <div className="flex items-start gap-3">
          <h2 className="min-w-0 flex-1 font-serif text-xl leading-snug tracking-tight text-balance">
            {t.subject || "No subject"}
          </h2>
          <div className="-mr-2 flex shrink-0 items-center">
            {t.companyId && (
              <Button look="ghost" icon={<Wrench />} onClick={() => setChange(true)}>
                Change request
              </Button>
            )}
            <Button look="ghost" icon={<MailOpen />} onClick={() => mark.mutate({ unread: true })}>
              Mark unread
            </Button>
          </div>
        </div>
        {!hideCompany && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
            {t.companyId ? (
              <>
                <span className="text-muted">Filed under</span>
                {/* The company itself is one press away; changing where it is filed is the quieter action. */}
                <Link
                  to="/app/companies/$id"
                  params={{ id: t.companyId }}
                  className="group flex h-7 items-center gap-1.5 rounded-lg border border-line-2 bg-raised pr-2 pl-1.5 font-medium shadow-btn hover:border-muted/60"
                >
                  <Avatar name={t.companyName ?? ""} size={16} />
                  <span className="max-w-64 truncate">{t.companyName}</span>
                  <ArrowUpRight className="size-3.5 text-muted group-hover:text-ink" />
                </Link>
              </>
            ) : (
              <span className="text-muted">Not filed under a company yet.</span>
            )}
            <Popover
              className="w-80 p-3"
              trigger={
                <Button look="ghost" className="h-7! px-2!" icon={t.companyId ? undefined : <Building2 />}>
                  {t.companyId ? "Move" : "File it"}
                </Button>
              }
            >
              <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">
                File this conversation under
              </p>
              <CompanyPicker value={t.companyId} onPick={(companyId) => mark.mutate({ companyId })} />
              {t.companyId && (
                <Button look="ghost" className="mt-2 w-full" onClick={() => mark.mutate({ companyId: null })}>
                  Take it out of {t.companyName}
                </Button>
              )}
            </Popover>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 md:p-6">
        {t.messages.map((m) => {
          const [fresh, quoted] = split(m.body);
          return (
            <article key={m.id} className="flex gap-3">
              <Avatar round size={28} name={m.direction === "out" ? "You" : m.fromName || m.fromEmail} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-medium">{m.direction === "out" ? "You" : m.fromName || m.fromEmail}</span>
                  <span className="truncate text-xs text-muted">
                    {m.direction === "out" ? `to ${m.toEmails}` : m.fromEmail}
                  </span>
                  <time className="ml-auto text-xs text-muted">
                    {new Date(m.sentAt).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </time>
                </p>
                <div className="mt-1.5 max-w-prose text-base leading-relaxed break-words whitespace-pre-wrap">
                  {fresh}
                </div>
                {quoted && (
                  <details className="mt-2 text-sm text-muted">
                    <summary className="w-fit rounded px-1 hover:bg-hover">Earlier messages</summary>
                    <div className="mt-2 max-w-prose border-l-2 border-line pl-3 break-words whitespace-pre-wrap">
                      {quoted}
                    </div>
                  </details>
                )}
                {m.attachments.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {m.attachments.map((a) => (
                      <a
                        key={a.id}
                        href={`/api/attachment/${m.id}/${a.id}?name=${encodeURIComponent(a.name)}`}
                        className="flex items-center gap-2 rounded-lg border border-line-2 px-2.5 py-1.5 text-sm hover:bg-hover"
                      >
                        <Download className="size-3.5 text-muted" />
                        <span className="max-w-52 truncate">{a.name}</span>
                        <span className="text-xs text-muted">{Math.max(1, Math.round(a.size / 1024))} KB</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <div className="shrink-0 border-t border-line p-3">
        <div className="rounded-xl border border-line-2 shadow-btn focus-within:border-accent">
          <textarea
            aria-label="Reply"
            rows={body ? 7 : 3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={`Reply to ${to}`}
            className="block w-full resize-none bg-transparent px-3 py-2.5 leading-relaxed outline-none"
          />
          <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
            {t.claude && (
              <>
                <input
                  aria-label="What the reply should say"
                  value={wishes}
                  onChange={(e) => setWishes(e.target.value)}
                  placeholder="What should it say? (optional)"
                  className="h-8 min-w-0 flex-1 rounded-lg bg-hover px-2.5 text-sm outline-none focus:ring-2 focus:ring-accent"
                />
                <Button icon={<Sparkles />} busy={draft.isPending} onClick={() => draft.mutate(undefined)}>
                  Draft with Claude
                </Button>
              </>
            )}
            <Button
              look="primary"
              icon={<Send />}
              className={cx(!t.claude && "ml-auto")}
              busy={send.isPending}
              disabled={!body.trim() || !to}
              onClick={() => send.mutate({ to, subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}` })}
            >
              Send
            </Button>
          </div>
        </div>
      </div>
      <Leaving>
        {change && (
          <CreateRecord what="changeRequests" companyId={t.companyId ?? undefined} onClose={() => setChange(false)} />
        )}
      </Leaving>
    </div>
  );
}
