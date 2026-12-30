import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  Activity,
  Archive,
  AtSign,
  Building2,
  Camera,
  CheckSquare,
  ChevronRight,
  CircleDollarSign,
  Copy,
  Download,
  ExternalLink,
  Footprints,
  Globe,
  Mail,
  Megaphone,
  MoreHorizontal,
  PenLine,
  Phone,
  Plus,
  StickyNote,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useState, useRef } from "react";
import { z } from "zod";

import { AdsTab } from "~/components/ads.tsx";
import { BillingTab } from "~/components/billing.tsx";
import { Timeline } from "~/components/events.tsx";
import { Composer, ThreadView } from "~/components/mail.tsx";
import {
  inOutreach,
  isDue,
  LeadSide,
  OutreachSide,
  setAside,
  useTouches,
  type Winning,
} from "~/components/outreach.tsx";
import { useDelete, useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import { ShootsTab } from "~/components/shoots.tsx";
import { copy, SiteTab } from "~/components/site.tsx";
import { TaskList } from "~/components/tasks.tsx";
import {
  Avatar,
  Button,
  Confirm,
  cx,
  DatePick,
  Editable,
  Empty,
  Failed,
  Loading,
  Menu,
  MenuItem,
  MenuLine,
  Pick,
  Segmented,
  Tag,
  Textarea,
  TextButton,
  toast,
  useAct,
} from "~/components/ui.tsx";
import { ago, compactDollars, hostOf, money } from "~/lib/format.ts";
import { OPENED, opensLine } from "~/lib/opens.ts";
import { type MailTemplate, mailTemplates } from "~/lib/outreach.ts";
import { COMPANY_KIND, COMPANY_STATUS, STAGES } from "~/lib/plans.ts";
import { ROAD, type Stage, stepsDone } from "~/lib/portal.ts";
import { load } from "~/lib/queries.ts";
import { addressOf, remember } from "~/lib/slugs.ts";
import { openAsStudio } from "~/server/content.ts";
import { createRecord, deleteEvents, type getCompany, importPastMail } from "~/server/fns.ts";

const TABS = [
  ["activity", "Activity", Activity],
  ["email", "Emails", Mail],
  ["notes", "Notes", StickyNote],
  ["tasks", "Tasks", CheckSquare],
  ["site", "Website", Globe],
  ["billing", "Billing", CircleDollarSign],
  ["ads", "Ads", Megaphone],
  ["photos", "Photos", Camera],
] as const;

export const Route = createFileRoute("/app/companies/$id")({
  // Links are written with the company's id. The address shows its readable name wherever that is known.
  params: { parse: (params) => params, stringify: ({ id }) => ({ id: addressOf(id) }) },
  validateSearch: z.object({
    // An address with a tab that does not exist opens the first tab instead of failing.
    tab: z
      .enum(["activity", "email", "notes", "tasks", "site", "billing", "ads", "photos"])
      .optional()
      .catch(undefined),
    thread: z.string().optional(),
    /** A new email is being written on the Emails tab. */
    write: z.boolean().optional().catch(undefined),
  }),
  component: CompanyPage,
});

export type CompanyRecord = Awaited<ReturnType<typeof getCompany>>;

function CompanyPage() {
  // The address carries the company's readable name. An older link carries its id, and is swapped once it loads.
  const { id: key } = Route.useParams();
  const { tab = "activity", thread, write } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { create } = useShell();
  const [deleting, setDeleting] = useState(false);
  // Once loaded, the company is asked for by its id. Its readable address can change while you are on the page,
  // when you give it a "Known as", and asking by the old address would then find nothing.
  const seen = useRef<{ id: string; keys: Set<string> }>(undefined);
  const record = useQuery(load.company(seen.current?.keys.has(key) ? seen.current.id : key));
  const id = record.data?.company.id ?? key;
  const slug = record.data?.company.slug;
  if (record.data) {
    remember([record.data.company]);
    if (seen.current?.id !== id) seen.current = { id, keys: new Set([id]) };
    seen.current.keys.add(key);
    if (slug) seen.current.keys.add(slug);
  }
  // On a phone the tabs sit below the details, so starting an email brings them up to where you are looking.
  const ready = !!record.data;
  useEffect(() => {
    if (write && ready) document.getElementById("company-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [write, ready]);
  useEffect(() => {
    if (slug && slug !== key) void navigate({ params: { id: slug }, search: (now) => now, replace: true });
  }, [slug, key, navigate]);
  const touches = useTouches(record.data?.company ?? null);
  const company = useSave("companies");
  const deal = useSave("deals");
  const remove = useDelete("companies", "Company deleted", () => void navigate({ to: "/app/companies" }));
  const forget = useAct((ids: string[]) => deleteEvents({ data: { ids } }), { done: "Removed from activity" });
  const reset = useAct((ids: string[]) => deleteEvents({ data: { ids } }), { done: "Back to not opened" });
  const past = useAct(() => importPastMail({ data: { id } }), {
    done: (r) => `${r.added} past ${r.added === 1 ? "email" : "emails"} added`,
  });

  if (record.isError)
    return (
      <>
        <Top title="Company" />
        <Failed error={record.error} />
      </>
    );
  const r = record.data;
  if (!r)
    return (
      <>
        <Top title="Company" />
        <Loading />
      </>
    );
  const c = r.company;
  // While a company is still being won, the side of its page leads with that work.
  const winning = inOutreach(c);
  const due = winning && isDue(c);
  const save = (field: string) => (value: string) => company.mutate({ id, values: { [field]: value || null } });
  const contacts = [...r.people, ...(c.email ? [{ name: c.name, email: c.email }] : [])];
  // The address of the site built for them, once it has a preview. Emails and the outreach rows link to it.
  const preview = r.sites.find((site) => site.previewDeploy)?.previewDeploy?.url ?? null;
  const count: Record<string, number> = {
    email: r.threads.length,
    notes: r.notes.length,
    tasks: r.tasks.filter((t) => !t.doneAt).length,
    site: r.changes.filter((x) => x.status !== "done").length,
  };

  return (
    <>
      <Top
        trail={
          <>
            <Link to="/app/companies" className="text-sm text-muted hover:text-ink max-sm:hidden">
              Companies
            </Link>
            <ChevronRight className="size-3.5 text-muted max-sm:hidden" />
          </>
        }
        icon={<Building2 />}
        title={c.name}
      />
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <aside
          className="w-full shrink-0 border-line max-lg:border-b lg:w-96 lg:overflow-y-auto lg:border-r"
          aria-label="Details"
        >
          <div className="px-5 pt-6 pb-5">
            <div className="flex items-center gap-3.5">
              <Avatar name={c.name} size={44} />
              <div className="min-w-0 flex-1 font-serif text-2xl leading-7 tracking-tight">
                <Editable label="Name" value={c.name} onSave={(name) => name && save("name")(name)} />
              </div>
            </div>
            <div className="mt-5 flex gap-1.5">
              {/* While an outreach email is due, writing it is the one thing to do here. */}
              <Button
                icon={<Mail />}
                look={due && c.email ? "primary" : "plain"}
                className="flex-1"
                onClick={() => void navigate({ search: { tab: "email", write: true } })}
              >
                {due && c.email ? (c.touches === 0 ? "Write the first email" : "Write a follow-up") : "Email"}
              </Button>
              <Button aria-label="New task" icon={<CheckSquare />} onClick={() => create("tasks", id)} />
              <Button
                aria-label="Open website"
                icon={<Globe />}
                disabled={!c.website}
                onClick={() =>
                  window.open(/^https?:/.test(c.website!) ? c.website! : `https://${c.website}`, "_blank", "noopener")
                }
              />
              <Menu trigger={<Button aria-label="More" icon={<MoreHorizontal />} />}>
                <MenuItem icon={<Plus />} onSelect={() => create("people", id)}>
                  New person
                </MenuItem>
                <MenuItem icon={<Plus />} onSelect={() => create("deals", id)}>
                  New deal
                </MenuItem>
                <MenuItem icon={<Download />} onSelect={() => past.mutate(undefined)}>
                  Bring in past email
                </MenuItem>
                {/* A lead nobody has written to yet can always be put in line for its first email. */}
                {c.status === "lead" && !c.outreach && (
                  <>
                    <MenuLine />
                    <MenuItem icon={<Mail />} onSelect={touches.start}>
                      Start outreach
                    </MenuItem>
                  </>
                )}
                {winning && (
                  <>
                    <MenuLine />
                    <MenuItem icon={<Phone />} onSelect={() => touches.log("call")}>
                      Log a call
                    </MenuItem>
                    <MenuItem icon={<Footprints />} onSelect={() => touches.log("visit")}>
                      Log a visit
                    </MenuItem>
                    <MenuItem icon={<Archive />} onSelect={touches.setAside}>
                      Set aside, not a fit for now
                    </MenuItem>
                  </>
                )}
                <MenuLine />
                <MenuItem danger icon={<Trash2 />} onSelect={() => setDeleting(true)}>
                  Delete company
                </MenuItem>
              </Menu>
            </div>
          </div>
          {r.stage === "waiting" && r.sites.length === 0 && !winning && !setAside(c) && c.status === "lead" && (
            <Section title="Where they stand">
              <p className="text-sm leading-relaxed text-muted">
                Nothing to show them yet. Build their site and put up its preview: the Website tab has the folder name
                and the command to start.
              </p>
              <div className="mt-3">
                <Button onClick={() => void navigate({ search: { tab: "site" } })}>Start their site</Button>
              </div>
            </Section>
          )}
          {(r.stage !== "waiting" || r.sites.length > 0) && (
            <Section title="Where they stand">
              <Journey
                stage={r.stage}
                site={r.sites[0]}
                portalUrl={r.portalUrl}
                previewLink={r.previewLink}
                opens={{
                  preview: r.events.filter((e) => e.kind === OPENED.preview).map((e) => e.createdAt),
                  page: r.events.filter((e) => e.kind === OPENED.page).map((e) => e.createdAt),
                }}
                onReset={(what) => {
                  const ids = r.events.filter((e) => e.kind === OPENED[what]).map((e) => e.id);
                  if (ids.length > 0) reset.mutate(ids);
                }}
                companyId={c.id}
                go={(to) => void navigate({ search: { tab: to } })}
              />
            </Section>
          )}
          {(winning || setAside(c)) && (
            <Section title="Outreach">
              <OutreachSide lead={c} preview={preview} />
            </Section>
          )}
          <Section title="Details">
            <Row label="Known as">
              <Editable label="Known as" value={c.knownAs} placeholder="Same as the name" onSave={save("knownAs")} />
            </Row>
            <Row label="Write to">
              <Editable label="Write to" value={c.contactName} placeholder="Nobody yet" onSave={save("contactName")} />
            </Row>
            <Row label="Status">
              <Pick label="Status" value={c.status} options={COMPANY_STATUS} onPick={save("status")} />
            </Row>
            <Row label="Type">
              <Pick label="Type" value={c.kind} options={COMPANY_KIND} onPick={save("kind")} />
            </Row>
            <Row label="Website">
              <Editable label="Website" value={c.website} show={hostOf(c.website)} onSave={save("website")} />
            </Row>
            <Row label="Email">
              <Editable label="Email" value={c.email} onSave={save("email")} />
            </Row>
            <Row label="Phone">
              <Editable label="Phone" value={c.phone} onSave={save("phone")} />
            </Row>
            <Row label="Address">
              <Editable label="Address" value={c.address} onSave={save("address")} />
            </Row>
            <Row label="City">
              <Editable label="City" value={c.city} onSave={save("city")} />
            </Row>
            <Row label="Category">
              <Editable label="Category" value={c.category} onSave={save("category")} />
            </Row>
            <Row label="Revenue">
              {c.revenue ? compactDollars(c.revenue) : <span className="text-muted">Unknown</span>}
            </Row>
            <Row label="Introduced by">
              <Editable
                label="Introduced by"
                value={c.introducedBy}
                placeholder="Nobody yet"
                onSave={save("introducedBy")}
              />
            </Row>
            <div className="pt-2">
              <span className="text-sm text-muted">What they do</span>
              <Textarea
                key={c.description ?? ""}
                defaultValue={c.description ?? ""}
                onBlur={(e) => e.target.value !== (c.description ?? "") && save("description")(e.target.value)}
                autoResize
                placeholder="A line or two about them"
                aria-label="What they do"
                className="mt-1 max-h-60 min-h-18 text-sm"
              />
            </div>
          </Section>
          <Section title="People" onAdd={() => create("people", id)} add="Add a person">
            {r.people.map((p) => (
              <PersonRow key={p.id} person={p} />
            ))}
            {r.people.length === 0 && <p className="text-sm text-muted">No people yet.</p>}
          </Section>
          <Section title="Deals" onAdd={() => create("deals", id)} add="Add a deal">
            {r.deals.map((d) => {
              const set = (values: Record<string, unknown>) => deal.mutate({ id: d.id, values });
              return (
                <div key={d.id} className="mb-2 rounded-lg p-3 text-sm shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate font-medium">{d.name}</span>
                    <Pick label="Stage" value={d.stage} options={STAGES} onPick={(stage) => set({ stage })} />
                  </div>
                  <p className="mt-1 text-muted tabular-nums">
                    {d.monthly || d.setup ? `${money(d.monthly)} a month, ${money(d.setup)} setup` : "No price yet"}
                  </p>
                  {d.stage !== "won" && d.stage !== "not_now" && (
                    <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
                      <div className="min-w-0 flex-1">
                        <Editable label="Next step" value={d.nextStep} onSave={(nextStep) => set({ nextStep })} />
                      </div>
                      <DatePick
                        label="Next step day"
                        value={d.nextStepAt}
                        onPick={(nextStepAt) => set({ nextStepAt })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {r.deals.length === 0 && <p className="text-sm text-muted">No deals yet.</p>}
          </Section>
          {r.prospect && (
            <Section title="Lead">
              <LeadSide lead={r.prospect} />
            </Section>
          )}
        </aside>
        <Tabs
          value={tab}
          onValueChange={(next) => next && void navigate({ search: { tab: next as typeof tab } })}
          className="flex min-w-0 flex-1 flex-col"
        >
          <TabsList
            aria-label="Company"
            id="company-tabs"
            className="flex h-12 shrink-0 gap-2 scrollbar-none overflow-x-auto overflow-y-hidden border-b border-line px-4"
          >
            {TABS.map(([name, label, Icon]) => (
              <TabsTab
                key={name}
                value={name}
                className="-mb-px flex items-center gap-1.5 border-b-2 border-transparent px-2 text-sm font-medium whitespace-nowrap text-muted hover:text-ink data-[selected]:border-accent data-[selected]:text-ink"
              >
                <Icon className="size-4" />
                {label}
                {!!count[name] && (
                  <span className="min-w-4.5 rounded-md bg-gray-bg px-1 text-center text-xs leading-4.5 text-gray-fg tabular-nums">
                    {count[name]}
                  </span>
                )}
              </TabsTab>
            ))}
          </TabsList>
          <TabsPanel value={tab} className="flex min-h-0 flex-1 flex-col lg:overflow-y-auto">
            {tab === "activity" && (
              <div className="p-6">
                <QuickNote companyId={id} />
                {r.events.length ? (
                  <Timeline events={r.events} onRemove={(one) => forget.mutate([one])} />
                ) : (
                  <Empty title="No activity yet" />
                )}
              </div>
            )}
            {tab === "email" && (
              <EmailTab
                record={r}
                thread={thread}
                onOpen={(to) => void navigate({ search: { tab: "email", ...(to ? { thread: to } : {}) } })}
                onCompose={() => void navigate({ search: { tab: "email", write: true } })}
                writing={write ? contacts : undefined}
                lead={due ? c : undefined}
                templates={mailTemplates({
                  company: c.knownAs ?? c.name,
                  contactName: r.people[0]?.name ?? c.contactName,
                  senderName: r.sender,
                  phone: r.phone,
                  portalUrl: r.portalUrl,
                  previewUrl: preview,
                  agreementWaiting: r.agreements.some((a) => a.status === "sent"),
                })}
              />
            )}
            {tab === "notes" && <NotesTab record={r} />}
            {tab === "tasks" &&
              (r.tasks.length ? (
                <>
                  <TaskList tasks={r.tasks} />
                  <div className="p-4">
                    <Button icon={<Plus />} onClick={() => create("tasks", id)}>
                      New task
                    </Button>
                  </div>
                </>
              ) : (
                <Empty
                  icon={<CheckSquare />}
                  title="No tasks"
                  action={
                    <Button look="primary" onClick={() => create("tasks", id)}>
                      Add a task
                    </Button>
                  }
                />
              ))}
            {tab === "site" && <SiteTab record={r} />}
            {tab === "billing" && <BillingTab record={r} />}
            {tab === "ads" && <AdsTab record={r} />}
            {tab === "photos" && (
              <ShootsTab companyId={id} onOpen={(id) => void navigate({ to: "/app/shoots/$id", params: { id } })} />
            )}
          </TabsPanel>
        </Tabs>
      </div>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${c.name}?`}
        text="Its deals, notes, tasks, sites and timeline are deleted too. This cannot be undone."
        action="Delete company"
        onConfirm={() => remove.mutate([id])}
      />
      {touches.modal}
    </>
  );
}

function Section({
  title,
  children,
  onAdd,
  add,
}: {
  title: string;
  children: ReactNode;
  onAdd?: () => void;
  add?: string;
}) {
  return (
    <section className="border-b border-line px-5 py-5 last:border-b-0">
      <div className="mb-2.5 flex h-6 items-center justify-between">
        <h2 className="font-serif text-[1.0625rem] tracking-tight">{title}</h2>
        {onAdd && (
          <Button look="ghost" aria-label={add ?? "Add"} icon={<Plus />} onClick={onAdd} className="-mr-1.5 size-7!" />
        )}
      </div>
      {children}
    </section>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid min-h-9 grid-cols-[7.5rem_1fr] items-center gap-2 text-sm">
    <span className="text-muted">{label}</span>
    <div className="min-w-0">{children}</div>
  </div>
);

function QuickNote({ companyId }: { companyId: string }) {
  const [body, setBody] = useState("");
  const add = useAct(
    () =>
      createRecord({
        data: {
          table: "notes",
          values: { companyId, title: body.trim().split("\n")[0]!.slice(0, 80), body: body.trim() },
        },
      }),
    { done: "Note added", after: () => setBody("") },
  );
  return (
    <div className="mb-4 rounded-xl border border-line-2 shadow-btn focus-within:border-accent">
      <Textarea
        bare
        autoResize
        value={body}
        onValueChange={setBody}
        submitShortcut="mod+enter"
        onSubmit={() => body.trim() && !add.isPending && add.mutate(undefined)}
        placeholder="Write a note"
        aria-label="Write a note"
        className="max-h-80 min-h-11 px-3 py-2.5"
      />
      {body.trim() && (
        <div className="flex justify-end px-2 pb-2">
          <Button look="primary" busy={add.isPending} onClick={() => add.mutate(undefined)}>
            Add note
          </Button>
        </div>
      )}
    </div>
  );
}

/** One person at the company. Every detail is changed where it stands, and they can be taken off here. */
function PersonRow({ person: p }: { person: CompanyRecord["people"][number] }) {
  const update = useSave("people");
  const remove = useDelete("people", "Person removed");
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const save = (key: string) => (value: string) =>
    update.mutate({ id: p.id, values: { [key]: key === "name" ? value : value || null } });
  return (
    <div className="py-1.5 text-sm">
      <div className="flex items-center gap-2.5">
        <Avatar name={p.name} round size={26} />
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((on) => !on)}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block truncate font-medium">
            {p.name} <span className="font-normal text-muted">{p.title}</span>
          </span>
          <span className="block truncate text-xs text-muted">
            {[p.email, p.phone].filter(Boolean).join(", ") || "No contact details"}
          </span>
        </button>
        <Button look="ghost" onClick={() => setOpen((on) => !on)}>
          {open ? "Done" : "Edit"}
        </Button>
      </div>
      {open && (
        <div className="mt-1 mb-2 ml-9 space-y-0.5 border-l border-line pl-3">
          <Row label="Name">
            <Editable label="Name" value={p.name} onSave={(value) => value.trim() && save("name")(value)} />
          </Row>
          <Row label="Role">
            <Editable label="Role" value={p.title} placeholder="Set role" onSave={save("title")} />
          </Row>
          <Row label="Email">
            <Editable label="Email" value={p.email} placeholder="Set email" onSave={save("email")} />
          </Row>
          <Row label="Phone">
            <Editable label="Phone" value={p.phone} placeholder="Set phone" onSave={save("phone")} />
          </Row>
          <Row label="Their page">
            <Segmented
              label={`What ${p.name} may do on the client page`}
              value={p.portalRole ?? "none"}
              options={[
                { value: "none", label: "No sign-in" },
                { value: "editor", label: "Editor" },
                { value: "owner", label: "Owner" },
              ]}
              onPick={(next) => {
                if (next !== "none" && !p.email) return toast("Set their email first: they sign in with it.", true);
                update.mutate({ id: p.id, values: { portalRole: next === "none" ? null : next } });
              }}
            />
          </Row>
          <Button look="ghost" icon={<Trash2 />} className="text-red-fg!" onClick={() => setConfirm(true)}>
            Remove from this company
          </Button>
        </div>
      )}
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Remove ${p.name}?`}
        text="They are deleted from Studio. Emails already filed under this company stay."
        action="Remove"
        onConfirm={() => remove.mutate([p.id])}
      />
    </div>
  );
}

function EmailTab({
  record: r,
  thread,
  onOpen,
  onCompose,
  writing,
  lead,
  templates,
}: {
  /** The company, while an outreach email is due to it, which the new email then starts from. */
  lead: Winning | undefined;
  record: CompanyRecord;
  thread: string | undefined;
  onOpen: (id?: string) => void;
  onCompose: () => void;
  /** The people a new email can go to, while one is being written. */
  writing: readonly { name: string; email: string | null }[] | undefined;
  templates: readonly MailTemplate[];
}) {
  if (writing)
    return (
      <Composer
        company={r.company.name}
        people={writing}
        lead={lead}
        templates={templates}
        onClose={() => onOpen()}
        onSent={(id) => onOpen(id)}
      />
    );
  if (thread) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <TextButton onClick={() => onOpen()} className="w-fit px-4 pt-3 text-sm">
          ← All emails
        </TextButton>
        <ThreadView id={thread} hideCompany />
      </div>
    );
  }
  if (r.threads.length === 0)
    return (
      <Empty
        icon={<AtSign />}
        title="No emails yet"
        action={
          <Button look="primary" onClick={onCompose}>
            Write an email
          </Button>
        }
      >
        Emails with anyone at {r.company.name} will show up here.
      </Empty>
    );
  return (
    <ul>
      <li className="flex justify-end border-b border-line px-5 py-2.5">
        <Button icon={<PenLine />} onClick={onCompose}>
          New email
        </Button>
      </li>
      {r.threads.map((t) => (
        <li key={t.id}>
          <button
            type="button"
            onClick={() => onOpen(t.id)}
            className="flex w-full items-center gap-3 border-b border-line px-5 py-3 text-left text-sm hover:bg-sunken"
          >
            <span className={cx("size-2 shrink-0 rounded-full", t.unread ? "bg-accent" : "bg-transparent")} />
            <span className="min-w-0 flex-1">
              <span className={cx("block truncate", t.unread ? "font-semibold" : "font-medium")}>
                {t.subject || "No subject"}
              </span>
              <span className="block truncate text-muted">
                {t.lastDirection === "out" && "You: "}
                {t.snippet}
              </span>
            </span>
            {t.lastDirection === "in" && !t.unread && <Tag tone="amber">Needs a reply</Tag>}
            <span className="text-xs text-muted">{ago(t.lastAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NotesTab({ record: r }: { record: CompanyRecord }) {
  const update = useSave("notes");
  const remove = useDelete("notes", "Note deleted");
  return (
    <div className="p-6">
      <QuickNote companyId={r.company.id} />
      {r.photos.length > 0 && (
        <section className="mb-5" aria-label="Photos they sent">
          <h2 className="mb-2 font-serif text-[1.0625rem] tracking-tight">Photos they sent</h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
            {r.photos.map((p) => (
              <li key={`${p.intake}-${p.n}`}>
                <a href={`/api/intake/${p.intake}/${p.n}`} target="_blank" rel="noreferrer">
                  <img
                    src={`/api/intake/${p.intake}/${p.n}`}
                    alt={`Number ${p.n + 1} from their enquiry`}
                    loading="lazy"
                    className="aspect-square w-full rounded-lg bg-sunken object-cover"
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="space-y-3">
        {r.notes.map((n) => (
          <article key={n.id} className="group rounded-xl p-4 shadow-card">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 font-semibold">
                <Editable
                  label="Title"
                  value={n.title}
                  placeholder="Untitled"
                  onSave={(title) => update.mutate({ id: n.id, values: { title } })}
                />
              </div>
              <span className="text-xs text-muted">{ago(n.updatedAt)}</span>
              <Button
                small
                look="ghost"
                aria-label="Delete note"
                onClick={() => remove.mutate([n.id])}
                icon={<Trash2 />}
                className="opacity-0 group-hover:opacity-100 hover:text-red-fg focus-visible:opacity-100"
              />
            </div>
            <Textarea
              bare
              autoResize
              key={n.updatedAt}
              defaultValue={n.body}
              aria-label="Note"
              onBlur={(e) => e.target.value !== n.body && update.mutate({ id: n.id, values: { body: e.target.value } })}
              className="mt-1 max-h-96 min-h-12"
            />
          </article>
        ))}
      </div>
    </div>
  );
}

/** A link to send a company, with a button to copy it and whether they have opened it. */
function SentLink({
  label,
  link,
  times,
  what,
  onReset,
}: {
  label: string;
  link: string;
  times: number[];
  what: string;
  /** Forgets every look so far: for looks that were yours, or a test. */
  onReset: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <dt className="font-medium">{label}</dt>
        <dd className={cx("truncate", times.length > 0 ? "text-green-fg" : "text-muted")}>
          {opensLine(times, ago) ?? "Not opened yet"}
        </dd>
      </div>
      <div className="flex shrink-0 items-center">
        {times.length > 0 && (
          <Button look="ghost" title="Forget these looks, if they were yours" onClick={onReset}>
            Reset
          </Button>
        )}
        <Button look="ghost" icon={<Copy />} onClick={() => copy(link, what)}>
          Copy
        </Button>
      </div>
    </div>
  );
}

/** The same six steps the client sees on their page, with what is yours to do next. */
function Journey({
  stage,
  site,
  portalUrl,
  previewLink,
  opens,
  onReset,
  companyId,
  go,
}: {
  companyId: string;
  previewLink: string | null;
  /** When they opened each link, as the timeline has it. */
  opens: { preview: number[]; page: number[] };
  /** Forgets every look at one of the two links. */
  onReset: (what: keyof typeof OPENED) => void;
  stage: Stage;
  site: { id: string; domain: string | null; status: string; downSince: number | null } | undefined;
  portalUrl: string | null;
  go: (tab: "billing" | "site") => void;
}) {
  const done = stepsDone(stage);
  const move: Record<Stage, string> = {
    declined: "They said no. Reopen the deal on the Billing tab if that changes.",
    waiting: "A site exists but it has no preview or client page yet.",
    design:
      "The preview is up. Yours: send them the preview link or their page link below, then follow up until they say it looks right.",
    price: "They like the site. Yours: set the price and send the agreement.",
    agreement: "The agreement is with them. Waiting for a signature.",
    payment: "Signed. Waiting for them to start the plan on their page.",
    building: !site
      ? "They are paying. Yours: build the site and put up the preview."
      : !site.domain
        ? "The preview is up. Yours: when they are happy with it, type their domain on the site's page."
        : "Their domain is set. Waiting for them to add the two records at their domain company.",
    live: site?.downSince ? "Their site is down. See the site's Domain tab." : "Live. Nothing owed by either side.",
  };
  return (
    <div className="text-sm">
      <p className="font-medium">
        {stage === "declined"
          ? "Declined"
          : done < ROAD.length
            ? `Step ${done + 1} of ${ROAD.length}: ${ROAD[done]!.label}`
            : "Live client"}
      </p>
      <div className="mt-2 flex gap-1" aria-hidden>
        {ROAD.map((step, at) => (
          <span
            key={step.key}
            title={step.label}
            className={cx("h-1 flex-1 rounded-full", at < done ? "bg-accent" : at === done ? "bg-brass" : "bg-line-2")}
          />
        ))}
      </div>
      <p className="mt-3 leading-relaxed text-muted">{move[stage]}</p>
      {(previewLink || portalUrl) && (
        <dl className="mt-3 space-y-2 border-t border-line pt-3">
          {previewLink && (
            <SentLink
              label="Preview link"
              link={previewLink}
              times={opens.preview}
              what="Preview link copied"
              onReset={() => onReset("preview")}
            />
          )}
          {portalUrl && (
            <SentLink
              label="Their page"
              link={portalUrl}
              times={opens.page}
              what="Their page link copied"
              onReset={() => onReset("page")}
            />
          )}
        </dl>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {(stage === "price" || stage === "agreement" || stage === "payment" || stage === "design") && (
          <Button onClick={() => go("billing")}>Price and agreement</Button>
        )}
        {site && (
          <Link
            to="/app/sites/$id"
            params={{ id: site.id }}
            search={site.domain && stage !== "live" ? { tab: "domain" } : {}}
          >
            <Button>Open the site</Button>
          </Link>
        )}
        {portalUrl ? (
          <Button
            icon={<ExternalLink />}
            onClick={() => {
              // The tab is opened at the click, which browsers allow, and pointed at their page once this browser is
              // marked as you: opened after the wait, it would be stopped as a pop-up.
              const tab = window.open("", "_blank");
              if (tab) tab.opener = null;
              void openAsStudio({ data: { companyId } }).finally(() => {
                if (tab) tab.location.href = portalUrl;
                else window.location.href = portalUrl;
              });
            }}
          >
            Their page
          </Button>
        ) : (
          <Button onClick={() => go("billing")}>Switch on their page</Button>
        )}
      </div>
    </div>
  );
}
