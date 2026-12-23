import { useQuery } from "@tanstack/react-query";
import { Copy, Globe, MoreHorizontal, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";

import { ago } from "~/lib/format.ts";
import { CHANGE_SIZE, CHANGE_STATUS, SITE_STATUS } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";
import { type getCompany, type listSites, type Table } from "~/server/fns.ts";

import { MakePrototype, PrototypeRow } from "./prototype.tsx";
import { useDelete, useSave } from "./records.ts";
import { useShell } from "./shell.tsx";
import { Button, Confirm, Editable, Empty, Menu, MenuItem, Pick, toast, Toggle } from "./ui.tsx";

type Company = Awaited<ReturnType<typeof getCompany>>;
type Site = Omit<Awaited<ReturnType<typeof listSites>>[number], "companyName" | "plan" | "forms">;

export const copy = (text: string, what = "Copied") => void navigator.clipboard.writeText(text).then(() => toast(what));

export function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line p-5 last:border-0">
      <div className="mb-3 flex min-h-8 items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SiteTab({ record: r }: { record: Company }) {
  const { create } = useShell();
  return (
    <>
      <Prototypes record={r} />
      <Block
        title="Site"
        action={
          <Button icon={<Plus />} onClick={() => create("sites", r.company.id)}>
            New site
          </Button>
        }
      >
        {r.sites.length === 0 && (
          <p className="text-sm text-muted">
            Add a site when they say yes. It keeps the address, the code and the form settings together.
          </p>
        )}
        <div className="space-y-4">
          {r.sites.map((s) => (
            <SiteCard key={s.id} site={s} appUrl={r.appUrl} />
          ))}
        </div>
      </Block>
      <Block
        title="Change requests"
        action={
          <Button icon={<Plus />} onClick={() => create("changeRequests", r.company.id)}>
            New request
          </Button>
        }
      >
        {r.changes.length === 0 ? (
          <p className="text-sm text-muted">
            Small changes are included in every plan. Bigger work gets a quote first.
          </p>
        ) : (
          <Changes changes={r.changes} />
        )}
      </Block>
    </>
  );
}

function Prototypes({ record: r }: { record: Company }) {
  const settings = useQuery(load.settings);
  const ready = !!settings.data?.claude;
  return (
    <Block
      title="Prototypes"
      action={
        <MakePrototype from={{ companyId: r.company.id }} disabled={!ready}>
          New prototype
        </MakePrototype>
      }
    >
      {r.designs.length > 0 ? (
        <div className="space-y-2">
          {r.designs.map((p) => (
            <PrototypeRow key={p.id} p={p} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">
          {settings.data && !ready
            ? "Connect Claude in Settings to design a new home page for them."
            : "Claude reads their current website and designs a new home page, to show them before they decide."}
        </p>
      )}
    </Block>
  );
}

/** Where a site is being served and what its last deploy measured, as the site builder reported it. */
function Deployed({ label, deploy: d }: { label: string; deploy: Site["previewDeploy"] }) {
  if (!d) return null;
  const lowest = Math.min(d.scores.performance, d.scores.accessibility, d.scores.bestPractices, d.scores.seo);
  return (
    <div className="grid min-h-8 grid-cols-[8rem_1fr] items-center gap-2 text-sm">
      <span className="text-muted">{label}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <a href={d.url} target="_blank" rel="noreferrer" className="truncate text-accent hover:underline">
          {d.url.replace(/^https:\/\//, "").replace(/\/$/, "")}
        </a>
        <span className="text-xs text-muted">
          {d.pages} pages, lowest score {lowest},{" "}
          {new Date(d.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          {d.run && (
            <>
              {", "}
              <a href={d.run} target="_blank" rel="noreferrer" className="hover:underline">
                build log
              </a>
            </>
          )}
        </span>
      </span>
    </div>
  );
}

export function SiteCard({ site: s, appUrl }: { site: Site; appUrl: string }) {
  const [deleting, setDeleting] = useState(false);
  const edit = useSave("sites");
  const update = { mutate: (values: Record<string, unknown>) => edit.mutate({ id: s.id, values }) };
  const remove = useDelete("sites", "Site deleted");
  const save = (key: string) => (value: string) => update.mutate({ [key]: value || null });
  const row = "grid min-h-8 grid-cols-[8rem_1fr] items-center gap-2 text-sm";
  const form = `<form action="${appUrl}/api/submissions/${s.submissionKey}" method="post">
  <input name="name" required>
  <input name="email" type="email" required>
  <textarea name="message" required></textarea>
  <input name="company_url" tabindex="-1" autocomplete="off" hidden>
  <button>Send</button>
</form>`;
  return (
    <article className="rounded-xl shadow-card">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Globe className="size-4 text-muted" />
        <div className="min-w-0 flex-1 font-medium">
          <Editable label="Name" value={s.name} onSave={(name) => name && update.mutate({ name })} />
        </div>
        <Pick label="Status" value={s.status} options={SITE_STATUS} onPick={save("status")} />
        <Menu trigger={<Button look="ghost" aria-label="Site options" icon={<MoreHorizontal />} />}>
          <MenuItem danger onSelect={() => setDeleting(true)}>
            Delete site
          </MenuItem>
        </Menu>
      </div>
      <div className="px-4 py-3">
        <div className={row}>
          <span className="text-muted">Preview name</span>
          <span className="flex min-w-0 items-center gap-2">
            <Editable label="Preview name" value={s.slug} onSave={save("slug")} />
            {s.slug && <span className="truncate text-muted">.morgannstovold.com</span>}
          </span>
        </div>
        <Deployed label="Preview" deploy={s.previewDeploy} />
        <Deployed label="Live" deploy={s.liveDeploy} />
        <div className={row}>
          <span className="text-muted">Own domain</span>
          <Editable label="Own domain" value={s.domain} placeholder="Add when they go live" onSave={save("domain")} />
        </div>
        <div className={row}>
          <span className="text-muted">GitHub repository</span>
          <Editable label="GitHub repository" value={s.repo} placeholder="owner/name" onSave={save("repo")} />
        </div>
        {s.repo && (
          <div className={row}>
            <span className="text-muted">Work on it</span>
            <button
              type="button"
              onClick={() => copy(`git clone git@github.com:${s.repo}.git`, "Command copied")}
              className="flex min-w-0 items-center gap-2 rounded-md bg-sunken px-2 py-1 text-left font-mono text-xs hover:bg-hover"
            >
              <span className="truncate">git clone git@github.com:{s.repo}.git</span>
              <Copy className="size-3 shrink-0 text-muted" />
            </button>
          </div>
        )}
        <div className={row}>
          <span className="text-muted">Working by hand</span>
          <span className="flex items-center gap-2.5">
            <Toggle label="Working by hand" on={s.byHand} onChange={(byHand) => update.mutate({ byHand })} />
            <span className="text-xs text-muted">{s.byHand ? "Automated work must leave this site alone" : "Off"}</span>
          </span>
        </div>
        {s.previewDeploy && (
          <div className={row}>
            <span className="text-muted">Replace design</span>
            <span className="flex items-center gap-2.5">
              <Toggle
                label="Show the preview in place of the early design"
                on={s.replacesDesign}
                onChange={(replacesDesign) => update.mutate({ replacesDesign })}
              />
              <span className="text-xs text-muted">
                {s.replacesDesign
                  ? "The link they were sent now opens this preview"
                  : "The link they were sent still opens the early design"}
              </span>
            </span>
          </div>
        )}
        <div className={row}>
          <span className="text-muted">Send forms to</span>
          <Editable
            label="Send forms to"
            value={s.notifyEmail}
            placeholder="Client's email address"
            onSave={save("notifyEmail")}
          />
        </div>
        <details className="mt-2 text-sm">
          <summary className="w-fit text-muted hover:text-ink">Contact form code</summary>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-sunken p-3 text-xs leading-relaxed">{form}</pre>
          <Button className="mt-2" icon={<Copy />} onClick={() => copy(form)}>
            Copy code
          </Button>
        </details>
        <div className="mt-3">
          <span className="text-sm text-muted">Brief</span>
          <textarea
            defaultValue={s.brief ?? ""}
            rows={4}
            aria-label="Brief"
            placeholder="Pages, style, what matters to them"
            onBlur={(e) => e.target.value !== (s.brief ?? "") && save("brief")(e.target.value)}
            className="mt-1 block w-full resize-y rounded-lg border border-line bg-transparent px-2.5 py-2 text-sm leading-relaxed outline-none focus:border-accent"
          />
        </div>
      </div>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${s.name}?`}
        text="This removes the record and its form messages from Studio. The code and the live site are not touched. This cannot be undone."
        action="Delete site"
        onConfirm={() => remove.mutate([s.id])}
      />
    </article>
  );
}

interface Change {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly size: string;
  readonly status: string;
  readonly source: string;
  readonly createdAt: number;
}
export function Changes({ changes }: { changes: readonly Change[] }) {
  const table: Table = "changeRequests";
  const update = useSave(table);
  const remove = useDelete(table, "Request deleted");
  if (changes.length === 0) return <Empty title="No change requests" />;
  return (
    <ul className="divide-y divide-line rounded-xl shadow-card">
      {changes.map((c) => (
        <li key={c.id} className="flex items-start gap-3 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{c.title}</p>
            {c.detail && c.detail !== c.title && (
              <p className="mt-0.5 break-words whitespace-pre-line text-ink-2">{c.detail}</p>
            )}
            <p className="mt-0.5 text-xs text-muted">
              {ago(c.createdAt)}
              {c.source !== "manual" && `, from the ${c.source}`}
            </p>
          </div>
          <Pick
            label="Size"
            value={c.size}
            options={CHANGE_SIZE}
            onPick={(size) => update.mutate({ id: c.id, values: { size } })}
          />
          <Pick
            label="Status"
            value={c.status}
            options={CHANGE_STATUS}
            onPick={(status) => update.mutate({ id: c.id, values: { status } })}
          />
          <Menu
            trigger={<Button look="ghost" aria-label="Request options" icon={<MoreHorizontal />} className="-my-1" />}
          >
            <MenuItem danger onSelect={() => remove.mutate([c.id])}>
              Delete request
            </MenuItem>
          </Menu>
        </li>
      ))}
    </ul>
  );
}
