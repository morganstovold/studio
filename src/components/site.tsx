import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Globe, MoreHorizontal, Plus } from "lucide-react";
import { type ReactNode } from "react";

import { ago, mid } from "~/lib/format.ts";
import { CHANGE_SIZE, CHANGE_STATUS, SITE_STATUS } from "~/lib/plans.ts";
import { CAUSES } from "~/lib/portal.ts";
import { load } from "~/lib/queries.ts";
import { type getCompany, type getSitesStatus, type listSites, type Table } from "~/server/fns.ts";

import { MakePrototype, PrototypeRow } from "./prototype.tsx";
import { useDelete, useSave } from "./records.ts";
import { useShell } from "./shell.tsx";
import { Button, Empty, Menu, MenuItem, Pick, Tag, toast } from "./ui.tsx";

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
            <SiteCard key={s.id} site={s} />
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
export function Deployed({ label, deploy: d }: { label: string; deploy: Site["previewDeploy"] }) {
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

/** A site on its company's page: where it is, how it stands, and the way to its own page. */
export function SiteCard({ site: s }: { site: Site }) {
  return (
    <article className="rounded-xl shadow-card">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Globe className="size-4 text-muted" />
        <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
        {s.downSince ? (
          <Tag tone="red" dot>
            Site down
          </Tag>
        ) : s.building ? (
          <Tag tone="blue" dot>
            Deploying
          </Tag>
        ) : s.lastFailed ? (
          <Tag tone="red" dot>
            Last deploy failed
          </Tag>
        ) : null}
        <Tag>{SITE_STATUS.find((o) => o.value === s.status)?.label ?? s.status}</Tag>
        <Link
          to="/app/sites/$id"
          params={{ id: s.id }}
          className="flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          Open site <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="px-4 py-3">
        <Deployed label="Preview" deploy={s.previewDeploy} />
        <Deployed label="Own domain" deploy={s.liveDeploy} />
        {!s.previewDeploy && !s.liveDeploy && <p className="text-sm text-muted">Not deployed yet.</p>}
      </div>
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

type Incident = Awaited<ReturnType<typeof getSitesStatus>>["incidents"][number];

const lasted = (from: number, to: number) => {
  const minutes = Math.max(1, Math.round((to - from) / 60_000));
  return minutes < 90
    ? `${minutes} min`
    : minutes < 2880
      ? `${Math.round(minutes / 60)} h`
      : `${Math.round(minutes / 1440)} days`;
};

/** Problems sites have had: what it was, whose move it is, when and for how long. */
export function Incidents({ list, named }: { list: Incident[]; named?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {list.map((one) => (
        <li key={one.id} className="flex items-start gap-3 py-2.5 text-sm">
          <span className="w-24 shrink-0 pt-0.5">
            <Tag tone={one.endedAt ? "gray" : one.severity === "down" ? "red" : "amber"} dot>
              {one.endedAt ? "Over" : one.severity === "down" ? "Down" : "Issue"}
            </Tag>
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-medium">
              {named && (
                <>
                  <Link
                    to="/app/sites/$id"
                    params={{ id: one.siteId }}
                    search={{ tab: "domain" }}
                    className="hover:underline"
                  >
                    {one.name}
                  </Link>
                  {": "}
                </>
              )}
              {CAUSES[one.cause].label}
            </span>
            <span className="ml-2 text-xs text-muted">
              {CAUSES[one.cause].yours ? "Ours to fix" : "Client's domain company"}
            </span>
            <span className="block text-muted">{one.detail}</span>
            {one.cloudflare && <span className="block text-xs text-muted">Cloudflare reported: {one.cloudflare}</span>}
          </span>
          <span className="shrink-0 text-right text-xs text-muted">
            {mid(ago(one.startedAt))}
            <span className="block">
              {one.endedAt
                ? `lasted ${lasted(one.startedAt, one.endedAt)}`
                : `${lasted(one.startedAt, Date.now())} so far`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
