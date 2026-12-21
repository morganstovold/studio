import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Building2, Copy, Download, MailOpen, Paperclip, Send, Sparkles, Wrench, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { footer, type MailTemplate } from "~/lib/outreach.ts";
import { load } from "~/lib/queries.ts";
import { draftOutreach, draftReply, getThread, sendEmail, sendOutreach, updateThread } from "~/server/fns.ts";

import { CompanyPicker, CreateRecord } from "./create.tsx";
import type { Winning } from "./outreach.tsx";
import { Avatar, Button, cx, Failed, Input, Leaving, Loading, Modal, Popover, Tag, toast, useAct } from "./ui.tsx";

/** A file picked to send, already read. */
interface Picked {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly data: string;
}
/** Matches MAX_ATTACHED on the server. */
const MOST = 15_000_000;
const kb = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
const ADDRESS = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;

async function read(file: File): Promise<Picked> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return { name: file.name, type: file.type || "application/octet-stream", size: file.size, data: btoa(binary) };
}

/** The files going out with an email: a button to add more, and each one with a way to take it off. */
function Files({ files, onChange }: { files: readonly Picked[]; onChange: (next: Picked[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const add = async (list: FileList | null) => {
    const picked = await Promise.all([...(list ?? [])].map(read));
    const next = [...files, ...picked].slice(0, 10);
    if (next.reduce((sum, f) => sum + f.size, 0) > MOST) return toast("Keep the files under 15 MB in all.", true);
    onChange(next);
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void add(e.target.files);
          e.target.value = "";
        }}
      />
      <Button icon={<Paperclip />} onClick={() => input.current?.click()}>
        Attach
      </Button>
      {files.map((f, n) => (
        <span
          key={`${f.name}-${n}`}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-line-2 pr-1 pl-2.5 text-sm"
        >
          <span className="max-w-44 truncate">{f.name}</span>
          <span className="text-xs text-muted">{kb(f.size)}</span>
          <button
            type="button"
            aria-label={`Remove ${f.name}`}
            onClick={() => onChange(files.filter((_, at) => at !== n))}
            className="grid size-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
    </>
  );
}

/** Several addresses on one line. Enter, a comma or leaving the field turns what was typed into one. */
function Addresses({
  label,
  value,
  onChange,
  known,
  focus,
}: {
  label: string;
  value: readonly string[];
  onChange: (next: string[]) => void;
  known: readonly { name: string; email: string | null }[];
  /** Put the cursor here as soon as the line appears, as when it was just asked for. */
  focus?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) field.current?.focus();
  }, [focus]);
  const list = useId();
  const take = (text: string) => {
    const found = text
      .split(/[\s,;]+/)
      .map((one) => one.trim().toLowerCase())
      .filter((one) => ADDRESS.test(one) && !value.includes(one));
    if (found.length) onChange([...value, ...found]);
    // What is not an address yet stays in the field to be finished.
    setTyped(found.length || !text.trim() ? "" : text);
  };
  return (
    <div className="flex min-h-8.5 flex-1 flex-wrap items-center gap-1.5">
      {value.map((one) => (
        <span key={one} className="flex h-7 items-center gap-1 rounded-md bg-hover pr-0.5 pl-2 text-sm">
          {one}
          <button
            type="button"
            aria-label={`Remove ${one}`}
            onClick={() => onChange(value.filter((other) => other !== one))}
            className="grid size-6 place-items-center rounded text-muted hover:text-ink"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        ref={field}
        aria-label={label}
        type="email"
        list={list}
        value={typed}
        onChange={(e) => (/[,;\s]$/.test(e.target.value) ? take(e.target.value) : setTyped(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            take(typed);
          }
          if (e.key === "Backspace" && !typed && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => take(typed)}
        className="h-7 min-w-40 flex-1 bg-transparent outline-none"
      />
      <datalist id={list}>
        {known
          .filter((p, at) => p.email && !value.includes(p.email) && known.findIndex((k) => k.email === p.email) === at)
          .map((p) => (
            <option key={p.email} value={p.email!}>
              {p.name}
            </option>
          ))}
      </datalist>
    </div>
  );
}

const ROW = "flex items-start gap-3 border-b border-line px-5 py-2 md:px-6";
const ROW_LABEL = "w-14 shrink-0 pt-1.5 text-sm text-muted";

const keep = () => toast("Clear your message first, so nothing you wrote is lost.", true);

/** A new email to someone at a company, written on that company's own page. */
/** The outreach email, as one of the emails a new message can start from. */
const OUTREACH = "outreach";

export function Composer({
  company,
  people,
  templates = [],
  lead,
  onClose,
  onSent,
}: {
  company: string;
  /**
   * Where winning this company stands, while an outreach email is due. The composer then starts from that email,
   * which goes out with your postal address and the way to opt out, counts toward the day's limit and plans the
   * follow-up.
   */
  lead?: Winning;
  people: readonly { name: string; email: string | null }[];
  /** Emails to start from. Picking one fills the subject and message, which stay yours to change. */
  templates?: readonly MailTemplate[];
  onClose: () => void;
  onSent: (threadId: string) => void;
}) {
  const known = people.filter((p) => p.email);
  const [to, setTo] = useState<string[]>(known[0]?.email ? [known[0].email] : []);
  const [cc, setCc] = useState<string[]>([]);
  const [copying, setCopying] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Picked[]>([]);
  const [from, setFrom] = useState<string | undefined>(lead ? OUTREACH : undefined);
  const queue = useQuery({ ...load.queue, enabled: !!lead });
  const q = queue.data;
  // What the outreach text started as, and whether that was a draft Claude wrote, which is kept until it is sent.
  const [written, setWritten] = useState("");
  const [saved, setSaved] = useState(false);
  const draft = useAct((claude: boolean) => draftOutreach({ data: { id: lead!.id, claude } }), {
    after: (made, claude) => {
      setFrom(OUTREACH);
      setSubject(made.subject);
      setBody(made.body);
      setWritten(made.body);
      setSaved(claude);
    },
  });
  const { mutate: writeDraft } = draft;
  const leadId = lead?.id;
  useEffect(() => {
    if (!lead) return;
    // A draft Claude wrote earlier is picked up where it was left. Otherwise the standard email is written fresh.
    if (lead.draftBody) {
      setSubject(lead.draftSubject ?? "");
      setBody(lead.draftBody);
      setWritten(lead.draftBody);
      setSaved(true);
    } else writeDraft(false);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);
  const outreach = !!lead && from === OUTREACH;
  const first = useAct(() => sendOutreach({ data: { id: lead!.id, subject, body } }), {
    done: `Sent to ${lead?.email}`,
    after: onClose,
  });
  const blocked =
    !outreach || !q
      ? undefined
      : !q.gmail
        ? "Connect Gmail in Settings to send from here."
        : !q.address
          ? "Add your postal address in Settings. It is required on first-contact email."
          : !lead.email
            ? "This company has no email address. Add one under Details on this page, or call them."
            : q.sent >= q.limit
              ? "You have reached today's limit."
              : undefined;
  // Words already typed are only replaced when they came from a template untouched.
  const untouched =
    !body.trim() || body === (from === OUTREACH ? written : templates.find((t) => t.key === from)?.body);
  // One address is who it is to. Any more on that line are copied in, which is what a second "To" amounts to.
  const send = useAct(
    () =>
      sendEmail({
        data: {
          to: to[0] ?? "",
          cc: [...to.slice(1), ...cc],
          subject,
          body,
          attachments: files.map(({ name, type, data }) => ({ name, type, data })),
        },
      }),
    { done: "Email sent", after: (out) => onSent(out.threadId) },
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 pt-3 pb-3 md:px-6">
        <button type="button" onClick={onClose} className="text-sm text-muted hover:text-ink">
          ← All emails
        </button>
        <h2 className="min-w-0 flex-1 truncate text-right font-serif text-lg tracking-tight">New email to {company}</h2>
      </div>
      {(templates.length > 0 || lead) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2 md:px-6">
          <span className="shrink-0 pr-1 text-sm text-muted">Start from</span>
          {lead && (
            <Button
              aria-pressed={outreach}
              className={outreach ? "border-accent!" : undefined}
              busy={draft.isPending}
              onClick={() => (untouched ? writeDraft(false) : keep())}
            >
              {lead.touches === 0 ? "First email" : `Follow-up ${lead.touches}`}
            </Button>
          )}
          {templates.map((one) => (
            <Button
              key={one.key}
              aria-pressed={from === one.key}
              className={from === one.key ? "border-accent!" : undefined}
              onClick={() => {
                if (!untouched) return keep();
                setFrom(one.key);
                setSubject(one.subject);
                setBody(one.body);
              }}
            >
              {one.label}
            </Button>
          ))}
          {outreach && q?.claude && (
            <Button
              icon={<Sparkles />}
              className="ml-auto"
              busy={draft.isPending}
              onClick={() => (untouched ? writeDraft(true) : keep())}
            >
              Write with Claude
            </Button>
          )}
        </div>
      )}
      {outreach && (
        <div className={ROW}>
          <span className={ROW_LABEL}>To</span>
          <span className="min-w-0 flex-1 truncate py-1.5 text-sm">
            {lead.email ?? <span className="text-red-fg">No email address yet</span>}
          </span>
          {body && (
            <span
              className="pt-1"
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
          {outreach && (saved || body !== written) && (
            <button
              type="button"
              className="shrink-0 py-1.5 text-sm whitespace-nowrap text-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
              title="Throws this one away and writes the standard email again."
              disabled={draft.isPending}
              onClick={() => writeDraft(false)}
            >
              Start over
            </button>
          )}
        </div>
      )}
      <div className={cx(ROW, outreach && "hidden")}>
        <span className={ROW_LABEL}>To</span>
        <Addresses label="To" value={to} onChange={setTo} known={known} />
        {!copying && (
          <button type="button" onClick={() => setCopying(true)} className="pt-1.5 text-sm text-muted hover:text-ink">
            Add Cc
          </button>
        )}
      </div>
      {copying && !outreach && (
        <div className={ROW}>
          <span className={ROW_LABEL}>Cc</span>
          <Addresses label="Cc" value={cc} onChange={setCc} known={known} focus />
        </div>
      )}
      <div className={ROW}>
        <span className={ROW_LABEL}>Subject</span>
        <input
          aria-label="Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="h-8.5 min-w-0 flex-1 bg-transparent font-medium outline-none"
        />
      </div>
      <textarea
        aria-label="Message"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Write your message"
        className="block min-h-56 w-full flex-1 resize-none bg-transparent px-5 py-4 leading-relaxed outline-none md:px-6"
      />
      {outreach && q && (
        <p
          className="shrink-0 border-t border-line px-5 py-3 text-sm whitespace-pre-line text-muted md:px-6"
          title="Added to every outreach email"
        >
          {footer(q.address || "Your postal address", q.signature).trim()}
        </p>
      )}
      {blocked && (
        <p className="shrink-0 bg-amber-bg px-5 py-2.5 text-sm text-amber-fg md:px-6">
          Sending is off: {blocked}{" "}
          {q && (!q.gmail || !q.address) && (
            <Link to="/app/settings" className="font-medium underline">
              Open Settings
            </Link>
          )}
        </p>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-5 py-3 md:px-6">
        {outreach ? (
          <>
            <Button
              icon={<Copy />}
              onClick={() =>
                void navigator.clipboard
                  .writeText(`${body}${q ? footer(q.address, q.signature) : ""}`)
                  .then(() => toast("Copied"))
              }
            >
              Copy
            </Button>
            {q && (
              <span className="text-sm text-muted">
                {q.sent} of {q.limit} sent in the last 24 hours
              </span>
            )}
            <Button
              look="primary"
              icon={<Send />}
              className="ml-auto"
              busy={first.isPending}
              disabled={!!blocked || !q || !subject.trim() || !body.trim()}
              onClick={() => first.mutate(undefined)}
            >
              Send
            </Button>
          </>
        ) : (
          <>
            <Files files={files} onChange={setFiles} />
            <Button
              look="primary"
              icon={<Send />}
              className="ml-auto"
              busy={send.isPending}
              disabled={!to.length || !subject.trim() || !body.trim()}
              onClick={() => send.mutate(undefined)}
            >
              Send
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Every email belongs to a company, so a new one starts by saying which. Picking one opens its Emails tab to write. */
export function FindCompany({ onClose }: { onClose: () => void }) {
  const companies = useQuery(load.companies);
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const words = typed.trim().toLowerCase();
  const found = (companies.data ?? []).filter((c) => c.name.toLowerCase().includes(words)).slice(0, 8);
  const open = (id: string) => {
    onClose();
    void navigate({ to: "/app/companies/$id", params: { id }, search: { tab: "email", write: true } });
  };
  return (
    <Modal open onClose={onClose} title="Who is the email for?">
      <Input
        aria-label="Find a company"
        placeholder="Find a company"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && found[0] && open(found[0].id)}
      />
      <ul className="mt-2 min-h-40">
        {found.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => open(c.id)}
              className="flex h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm hover:bg-hover"
            >
              <Avatar name={c.name} />
              <span className="truncate">{c.name}</span>
            </button>
          </li>
        ))}
        {companies.data && found.length === 0 && (
          <li className="px-2 py-3 text-sm text-muted">No company by that name. Add it under Companies first.</li>
        )}
      </ul>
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
  // Null until it is touched: then everyone else on the last email is copied in, as "reply all" would.
  const [copied, setCopied] = useState<string[] | null>(null);
  const [files, setFiles] = useState<Picked[]>([]);
  const send = useAct(
    (input: { to: string; cc: string[]; subject: string }) =>
      sendEmail({
        data: {
          ...input,
          body,
          threadId: id,
          attachments: files.map(({ name, type, data }) => ({ name, type, data })),
        },
      }),
    {
      done: "Reply sent",
      after: () => {
        setBody("");
        setFiles([]);
      },
    },
  );
  const draft = useAct(() => draftReply({ data: { threadId: id, wishes } }), { after: (out) => setBody(out.body) });

  const unread = thread.data?.unread;
  const { mutate } = mark;
  useEffect(() => {
    setBody("");
    setCopied(null);
    setFiles([]);
  }, [id]);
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
  const others = (last?.toEmails ?? "")
    .split(",")
    .map((one) => one.trim().toLowerCase())
    .filter((one) => one && one !== to.toLowerCase() && !t.mine.includes(one));
  const cc = copied ?? [...new Set(others)];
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
          {(cc.length > 0 || copied) && (
            <div className="flex items-start gap-2 border-t border-line px-3 py-1.5 text-sm">
              <span className="pt-1 text-muted">Cc</span>
              <Addresses label="Cc" value={cc} onChange={setCopied} known={[]} focus={copied?.length === 0} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
            <Files files={files} onChange={setFiles} />
            {cc.length === 0 && !copied && (
              <Button look="ghost" onClick={() => setCopied([])}>
                Add Cc
              </Button>
            )}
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
              onClick={() => send.mutate({ to, cc, subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}` })}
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
