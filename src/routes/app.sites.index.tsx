import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Building2, CircleDot, Gauge, Globe, Link2, MessageSquareText, Plus, Rocket } from "lucide-react";
import { useState } from "react";

import { useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import { Incidents } from "~/components/site.tsx";
import { None, Table } from "~/components/table.tsx";
import { Avatar, Button, Empty, Failed, Loading, Pick, Skeleton, Tag } from "~/components/ui.tsx";
import { ago } from "~/lib/format.ts";
import { SITE_STATUS } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/sites/")({ component: SitesPage });

function SitesPage() {
  const { create } = useShell();
  const navigate = useNavigate();
  // Kept fresh, so a deploy started anywhere shows here.
  const list = useQuery({ ...load.sites, refetchInterval: 15_000 });
  const update = useSave("sites");
  return (
    <>
      <Top icon={<Globe />} title="Sites">
        <Button look="primary" icon={<Plus />} onClick={() => create("sites")}>
          New site
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <>
          <Status sites={list.data} />
          <Table
            rows={list.data}
            noun="sites"
            search={(s) => `${s.name} ${s.companyName} ${s.domain}`}
            filters={[{ label: "Status", options: SITE_STATUS, of: (s) => s.status }]}
            onOpen={(s) => void navigate({ to: "/app/sites/$id", params: { id: s.id } })}
            empty={
              <Empty
                icon={<Globe />}
                title="No sites yet"
                action={
                  <Button look="primary" onClick={() => create("sites")}>
                    Add a site
                  </Button>
                }
              >
                A site appears here the first time it is deployed, with its addresses, deploys and form messages.
              </Empty>
            }
            columns={[
              {
                key: "name",
                label: "Site",
                icon: <Globe />,
                width: 250,
                sort: (s) => s.name,
                cell: (s) => (
                  <Link to="/app/sites/$id" params={{ id: s.id }} className="flex items-center gap-2 font-medium">
                    <Avatar name={s.name} />
                    <span className="truncate">{s.name}</span>
                  </Link>
                ),
              },
              {
                key: "company",
                label: "Company",
                icon: <Building2 />,
                width: 200,
                sort: (s) => s.companyName,
                cell: (s) =>
                  s.companyId ? (
                    <Link
                      to="/app/companies/$id"
                      params={{ id: s.companyId }}
                      search={{ tab: "site" }}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:underline"
                    >
                      {s.companyName}
                    </Link>
                  ) : (
                    <None />
                  ),
              },
              {
                key: "status",
                label: "Status",
                icon: <CircleDot />,
                width: 130,
                sort: (s) => SITE_STATUS.findIndex((o) => o.value === s.status),
                cell: (s) => (
                  <Pick
                    label="Status"
                    value={s.status}
                    options={SITE_STATUS}
                    onPick={(status) => update.mutate({ id: s.id, values: { status } })}
                  />
                ),
              },
              {
                key: "preview",
                label: "Preview",
                icon: <Link2 />,
                width: 250,
                cell: (s) =>
                  s.previewDeploy ? (
                    <a
                      href={s.previewDeploy.url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-accent hover:underline"
                    >
                      {s.previewDeploy.url.replace(/^https:\/\//, "").replace(/\/$/, "")}
                    </a>
                  ) : (
                    <None />
                  ),
              },
              {
                key: "domain",
                label: "Own domain",
                icon: <Globe />,
                width: 190,
                sort: (s) => s.domain ?? "",
                cell: (s) => (s.domain ? `www.${s.domain}` : <None />),
              },
              {
                key: "deploy",
                label: "Last deploy",
                icon: <Rocket />,
                width: 170,
                sort: (s) => Math.max(s.previewDeploy?.at ?? 0, s.liveDeploy?.at ?? 0),
                cell: (s) => {
                  const at = Math.max(s.previewDeploy?.at ?? 0, s.liveDeploy?.at ?? 0);
                  return s.downSince ? (
                    <Tag tone="red" dot>
                      Site down
                    </Tag>
                  ) : s.building ? (
                    <Tag tone="blue" dot>
                      Deploying
                    </Tag>
                  ) : s.lastFailed ? (
                    <Tag tone="red" dot>
                      Failed
                    </Tag>
                  ) : at ? (
                    ago(at)
                  ) : (
                    <None />
                  );
                },
              },
              {
                key: "scores",
                label: "Scores",
                icon: <Gauge />,
                width: 120,
                cell: (s) => {
                  const d = s.liveDeploy ?? s.previewDeploy;
                  if (!d) return <None />;
                  const low = Math.min(
                    d.scores.performance,
                    d.scores.accessibility,
                    d.scores.bestPractices,
                    d.scores.seo,
                  );
                  return (
                    <Tag tone={low >= 100 ? "green" : low >= 90 ? "amber" : "red"}>
                      {low === 100 ? "All 100" : `Lowest ${low}`}
                    </Tag>
                  );
                },
              },
              {
                key: "forms",
                label: "Form messages",
                icon: <MessageSquareText />,
                width: 140,
                right: true,
                sort: (s) => s.forms,
                cell: (s) => s.forms || <None />,
              },
            ]}
          />
        </>
      )}
    </>
  );
}

/** How the sites are doing as a whole: anything down or troubled, what Cloudflare says, and the last month's problems. */
function Status({
  sites,
}: {
  sites: {
    id: string;
    domain: string | null;
    downSince: number | null;
    health: { problem?: { severity: string } | null } | null;
  }[];
}) {
  const status = useQuery({ ...load.sitesStatus, refetchInterval: 60_000 });
  const [open, setOpen] = useState(false);
  const watched = sites.filter((s) => s.domain);
  const down = watched.filter((s) => s.downSince).length;
  const issues = watched.filter((s) => !s.downSince && s.health?.problem).length;
  const incidents = status.data?.incidents ?? [];
  const tone = down ? "bg-red-bg text-red-fg" : issues ? "bg-amber-bg text-amber-fg" : "bg-green-bg text-green-fg";
  return (
    <section aria-label="Status" className="border-b border-line px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium ${tone}`}>
          <span className="size-2 rounded-full bg-current" aria-hidden />
          {watched.length === 0
            ? "No live sites yet"
            : down
              ? `${down} ${down === 1 ? "site is" : "sites are"} down`
              : issues
                ? `${issues} ${issues === 1 ? "site has" : "sites have"} a problem`
                : watched.length === 1
                  ? "Your live site is up"
                  : `All ${watched.length} live sites are up`}
        </span>
        <span className="text-sm text-muted">
          {status.data ? (
            <>
              Cloudflare:{" "}
              <a
                href="https://www.cloudflarestatus.com"
                target="_blank"
                rel="noreferrer"
                className={status.data.cloudflare.troubled ? "text-amber-fg underline" : "hover:underline"}
              >
                {status.data.cloudflare.summary}
              </a>
            </>
          ) : (
            <Skeleton className="h-4 w-48" />
          )}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="ml-auto text-sm text-muted hover:text-ink"
        >
          {incidents.length === 0 ? "No problems in 30 days" : `${incidents.length} in 30 days`}{" "}
          {incidents.length > 0 && (open ? "▴" : "▾")}
        </button>
      </div>
      {(open || down + issues > 0) && incidents.length > 0 && (
        <div className="mt-3">
          <Incidents list={open ? incidents : incidents.filter((one) => !one.endedAt)} named />
        </div>
      )}
    </section>
  );
}
