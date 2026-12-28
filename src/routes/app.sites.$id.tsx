import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  BarChart3,
  Building2,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  LoaderCircle,
  MessageSquareText,
  MoreHorizontal,
  PenLine,
  RefreshCw,
  Rocket,
  Settings2,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { z } from "zod";

import { useDelete, useSave } from "~/components/records.ts";
import { Top } from "~/components/shell.tsx";
import { copy, Incidents } from "~/components/site.tsx";
import {
  Avatar,
  Button,
  Confirm,
  cx,
  Editable,
  Empty,
  Failed,
  Loading,
  Menu,
  MenuItem,
  Pick,
  problemText,
  Segmented,
  Skeleton,
  Tag,
  toast,
  Toggle,
  VisitorsLoading,
  useAct,
} from "~/components/ui.tsx";
import { ago, mid } from "~/lib/format.ts";
import { SITE_STATUS } from "~/lib/plans.ts";
import { CAUSES, SITES_TARGET } from "~/lib/portal.ts";
import { load } from "~/lib/queries.ts";
import { getSiteContent, openSiteEditor } from "~/server/content.ts";
import {
  checkSiteDomain,
  deploySite,
  getDeployLog,
  getHostname,
  type getSite,
  getVisitors,
  setSiteDomain,
  deleteMessage,
  removeSiteDomain,
} from "~/server/fns.ts";

const TABS = [
  ["deploys", "Deploys", Rocket],
  ["domain", "Domain", Link2],
  ["messages", "Form messages", MessageSquareText],
  ["content", "Content", PenLine],
  ["visitors", "Visitors", BarChart3],
  ["settings", "Settings", Settings2],
] as const;
type Tab = (typeof TABS)[number][0];

export const Route = createFileRoute("/app/sites/$id")({
  validateSearch: z.object({
    tab: z.enum(["deploys", "domain", "messages", "content", "visitors", "settings"]).optional().catch(undefined),
  }),
  component: SitePage,
});

type Loaded = Awaited<ReturnType<typeof getSite>>;
type Deploy = Loaded["deploys"][number];
type Stage = "preview" | "live";

const busy = (d: Deploy) => d.status === "queued" || d.status === "running";
const host = (url: string) => url.replace(/^https:\/\//, "").replace(/\/$/, "");
const STATE: Record<Deploy["status"], { label: string; tone: "gray" | "blue" | "green" | "red" | "amber" }> = {
  queued: { label: "Starting", tone: "blue" },
  running: { label: "Deploying", tone: "blue" },
  passed: { label: "Deployed", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  lost: { label: "No word back", tone: "amber" },
};

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid min-h-9 grid-cols-[7.5rem_1fr] items-center gap-2 text-sm">
    <span className="text-muted">{label}</span>
    <div className="min-w-0">{children}</div>
  </div>
);

function SitePage() {
  const { id } = Route.useParams();
  const tab: Tab = Route.useSearch().tab ?? "deploys";
  const navigate = useNavigate({ from: Route.fullPath });
  const queries = useQueryClient();
  // While a deploy is under way the page asks again every few seconds, so its steps turn over by themselves.
  const found = useQuery({
    ...load.site(id),
    refetchInterval: (query) => (query.state.data?.deploys.some(busy) ? 4000 : false),
  });
  const [deleting, setDeleting] = useState(false);
  const edit = useSave("sites");
  const remove = useDelete("sites", "Site deleted", () => void navigate({ to: "/app/sites" }));
  const deploy = useMutation({
    mutationFn: (stage: Stage) => deploySite({ data: { id, stage } }),
    onSuccess: () => void navigate({ search: { tab: "deploys" } }),
    onError: (error) => toast(problemText(error), true),
    onSettled: () => queries.invalidateQueries({ queryKey: ["sites"] }),
  });

  if (found.isError)
    return (
      <>
        <Top title="Site" />
        <Failed error={found.error} />
      </>
    );
  if (!found.data)
    return (
      <>
        <Top title="Site" />
        <Loading />
      </>
    );
  const r = found.data;
  const s = r.site;
  const update = (values: Record<string, unknown>) => edit.mutate({ id, values });
  const running = (stage: Stage) => deploy.isPending || r.deploys.some((d) => d.stage === stage && busy(d));
  const now = r.deploys.find(busy);
  const last = r.deploys[0];

  return (
    <>
      <Top
        icon={<Globe />}
        title={s.name}
        trail={
          <>
            {s.companyId && r.companyName !== s.name ? (
              <Link
                to="/app/companies/$id"
                params={{ id: s.companyId }}
                search={{ tab: "site" }}
                className="max-w-48 truncate text-sm text-muted hover:text-ink max-sm:hidden"
              >
                {r.companyName}
              </Link>
            ) : (
              <Link to="/app/sites" className="text-sm text-muted hover:text-ink max-sm:hidden">
                Sites
              </Link>
            )}
            <ChevronRight className="size-3.5 shrink-0 text-muted max-sm:hidden" />
          </>
        }
      >
        <Menu trigger={<Button look="ghost" aria-label="Site options" icon={<MoreHorizontal />} />}>
          <MenuItem danger onSelect={() => setDeleting(true)}>
            Delete site
          </MenuItem>
        </Menu>
      </Top>
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <aside
          className="w-full shrink-0 border-line max-lg:border-b lg:w-80 lg:overflow-y-auto lg:border-r xl:w-96"
          aria-label="Details"
        >
          <div className="px-5 pt-6 pb-5">
            <div className="flex items-center gap-3.5">
              <Avatar name={s.name} size={44} />
              <div className="min-w-0 flex-1 font-serif text-2xl leading-7 tracking-tight">
                <Editable label="Name" value={s.name} onSave={(name) => name && update({ name })} />
              </div>
            </div>
            <div
              className={cx(
                "mt-5 flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm",
                s.downSince || last?.status === "failed"
                  ? "bg-red-bg text-red-fg"
                  : now
                    ? "bg-blue-bg text-blue-fg"
                    : "bg-sunken",
              )}
            >
              {s.downSince ? (
                <span>
                  Down since {mid(ago(s.downSince))}. {s.health?.problem?.detail ?? `www.${s.domain} is not answering.`}
                </span>
              ) : now ? (
                <>
                  <LoaderCircle className="size-4 shrink-0 animate-spin" />
                  <span>
                    {now.stage === "preview" ? "Preview" : "Production"}:{" "}
                    {now.status === "queued" ? "waiting for the job to start" : "checking and deploying"}, started{" "}
                    {mid(ago(now.startedAt))}
                  </span>
                </>
              ) : last ? (
                <span>
                  {last.stage === "preview" ? "Preview" : "Production"}{" "}
                  {last.status === "passed"
                    ? "deployed"
                    : last.status === "failed"
                      ? "deploy failed"
                      : "deploy never reported back"}{" "}
                  {mid(ago(last.endedAt ?? last.startedAt))}
                </span>
              ) : (
                <span className="text-muted">Never deployed from a job Studio heard from.</span>
              )}
            </div>
          </div>
          {s.domain && !(s.liveDeploy && new URL(s.liveDeploy.url).hostname === `www.${s.domain}`) && (
            <div className="border-t border-line bg-amber-bg px-5 py-4 text-sm text-amber-fg">
              <p className="font-medium">Not yet deployed for www.{s.domain}</p>
              <p className="mt-1">
                This is our half of connecting the domain, and it does not need the client's records. Until it passes,
                their address shows an error.
              </p>
              <div className="mt-3">
                <Button
                  look="primary"
                  icon={running("live") ? <LoaderCircle className="animate-spin" /> : <Rocket />}
                  disabled={running("live") || !r.canDeploy}
                  onClick={() => deploy.mutate("live")}
                >
                  {running("live") ? `Deploying for ${s.domain}` : `Deploy for ${s.domain}`}
                </Button>
              </div>
            </div>
          )}
          <div className="border-t border-line px-5 py-4">
            <Row label="Company">
              {s.companyId ? (
                <Link
                  to="/app/companies/$id"
                  params={{ id: s.companyId }}
                  search={{ tab: "site" }}
                  className="flex w-fit items-center gap-1.5 text-accent hover:underline"
                >
                  <Building2 className="size-3.5" />
                  {r.companyName}
                </Link>
              ) : (
                <span className="text-muted">None</span>
              )}
            </Row>
            <Row label="Status">
              <Pick label="Status" value={s.status} options={SITE_STATUS} onPick={(status) => update({ status })} />
            </Row>
            <Row label="Preview">
              {s.previewDeploy ? (
                <Out href={s.previewDeploy.url} />
              ) : (
                <span className="text-muted">{s.slug ? `${s.slug}.morgannstovold.com, not deployed` : "None"}</span>
              )}
            </Row>
            <Row label="Own domain">
              {s.liveDeploy ? (
                <Out href={s.liveDeploy.url} />
              ) : (
                <button
                  type="button"
                  className="text-accent hover:underline"
                  onClick={() => void navigate({ search: { tab: "domain" } })}
                >
                  {s.domain ? `www.${s.domain}, not deployed` : "Add a domain"}
                </button>
              )}
            </Row>
            {s.previewDeploy && (
              <Row label="Scores">
                <Scores scores={s.previewDeploy.scores} />{" "}
                <span className="text-muted">{s.previewDeploy.pages} pages</span>
              </Row>
            )}
            <Row label="Form messages">
              <button
                type="button"
                className="hover:underline"
                onClick={() => void navigate({ search: { tab: "messages" } })}
              >
                {r.messages.length || "None yet"}
              </button>
            </Row>
          </div>
        </aside>
        <Tabs
          value={tab}
          onValueChange={(next) => next && void navigate({ search: { tab: next as Tab } })}
          className="flex min-w-0 flex-1 flex-col"
        >
          <TabsList
            aria-label="Site"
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
                {name === "messages" && r.messages.length > 0 && (
                  <span className="min-w-4.5 rounded-md bg-gray-bg px-1 text-center text-xs leading-4.5 text-gray-fg tabular-nums">
                    {r.messages.length}
                  </span>
                )}
              </TabsTab>
            ))}
          </TabsList>
          <TabsPanel value={tab} className="flex min-h-0 flex-1 flex-col lg:overflow-y-auto">
            {tab === "deploys" && <Deploys r={r} running={running} deploy={(stage) => deploy.mutate(stage)} />}
            {tab === "domain" && <Domain r={r} running={running("live")} deploy={() => deploy.mutate("live")} />}
            {tab === "messages" && (
              <Messages r={r} save={(notifyEmail) => update({ notifyEmail: notifyEmail || null })} />
            )}
            {tab === "content" && <Content siteId={s.id} />}
            {tab === "visitors" && <Visitors r={r} />}
            {tab === "settings" && (
              <div className="max-w-2xl p-6">
                <div className="flex items-start gap-3 text-sm">
                  <Toggle label="Working by hand" on={s.byHand} onChange={(byHand) => update({ byHand })} />
                  <span>
                    Working by hand
                    <span className="block text-xs text-muted">
                      While on, nothing automated may touch this site, and it cannot be deployed from here.
                    </span>
                  </span>
                </div>
                <fieldset className="mt-6 text-sm">
                  <legend className="text-muted">Blog, gallery, events and sponsors</legend>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    The page each is listed on, as in the site's plan. With one filled in, the client's page offers the
                    editor for it. Every deploy writes these from the site's plan, so a change typed here lasts until
                    the next one.
                  </p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {(["posts", "albums", "events", "sponsors"] as const).map((kind) => (
                      <label key={kind} className="block">
                        <span className="text-xs text-muted capitalize">{kind}</span>
                        <input
                          key={s.content?.[kind] ?? ""}
                          defaultValue={s.content?.[kind] ?? ""}
                          placeholder={
                            { posts: "/news/", albums: "/projects/", events: "/events/", sponsors: "/sponsors/" }[kind]
                          }
                          onBlur={(e) => {
                            const value = e.target.value.trim();
                            if (value === (s.content?.[kind] ?? "")) return;
                            const next = { ...s.content, [kind]: value || undefined };
                            update({
                              content: next.posts || next.albums || next.events || next.sponsors ? next : null,
                            });
                          }}
                          className="mt-1 block h-8.5 w-full rounded-lg border border-line bg-transparent px-2.5 outline-none focus:border-accent"
                        />
                      </label>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-muted">Write and edit them under the Content tab.</p>
                </fieldset>
                <label className="mt-6 block text-sm">
                  <span className="text-muted">Brief</span>
                  <textarea
                    defaultValue={s.brief ?? ""}
                    rows={6}
                    placeholder="Pages, style, what matters to them"
                    onBlur={(e) => e.target.value !== (s.brief ?? "") && update({ brief: e.target.value || null })}
                    className="mt-1 block w-full resize-y rounded-lg border border-line bg-transparent px-2.5 py-2 leading-relaxed outline-none focus:border-accent"
                  />
                </label>
                <p className="mt-6 text-xs text-muted">
                  Preview name <span className="font-mono">{s.slug ?? "none"}</span>. It is the site's folder, its
                  preview address and its form address, so it is not changed here.
                </p>
              </div>
            )}
          </TabsPanel>
        </Tabs>
      </div>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${s.name}?`}
        text="This removes the record, its deploy history and its form messages from Studio. The code and the live site are not touched. This cannot be undone."
        action="Delete site"
        onConfirm={() => remove.mutate([s.id])}
      />
    </>
  );
}

const Out = ({ href }: { href: string }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="flex w-fit max-w-full items-center gap-1.5 text-accent hover:underline"
  >
    <span className="truncate">{host(href)}</span>
    <ExternalLink className="size-3 shrink-0" />
  </a>
);

function Scores({ scores }: { scores: NonNullable<Deploy["scores"]> }) {
  const lowest = Math.min(scores.performance, scores.accessibility, scores.bestPractices, scores.seo);
  return (
    <span
      title={`Speed ${scores.performance}, accessibility ${scores.accessibility}, best practices ${scores.bestPractices}, search ${scores.seo}`}
    >
      <Tag tone={lowest >= 100 ? "green" : lowest >= 90 ? "amber" : "red"}>
        {lowest === 100 ? "All 100" : `Lowest ${lowest}`}
      </Tag>
    </span>
  );
}

// ── Deploys ───────────────────────────────────────────────────────────────────────────────────────

function Target({
  title,
  about,
  address,
  last,
  action,
  busy: going,
  disabled,
  onDeploy,
}: {
  title: string;
  about: string;
  address: ReactNode;
  last: { at: number } | null | undefined;
  action: string;
  busy: boolean;
  disabled: boolean;
  onDeploy: () => void;
}) {
  return (
    <div className="flex flex-col rounded-xl p-4 shadow-card">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-0.5 text-xs text-muted">{about}</p>
      <div className="mt-3 min-h-5 text-sm">{address}</div>
      <p className="mt-1 text-xs text-muted">{last ? `Deployed ${mid(ago(last.at))}` : "Not deployed yet"}</p>
      <div className="mt-4">
        <Button
          icon={going ? <LoaderCircle className="animate-spin" /> : <Rocket />}
          disabled={going || disabled}
          onClick={onDeploy}
        >
          {going ? "Deploying" : action}
        </Button>
      </div>
    </div>
  );
}

function Deploys({
  r,
  running,
  deploy,
}: {
  r: Loaded;
  running: (stage: Stage) => boolean;
  deploy: (stage: Stage) => void;
}) {
  const [open, setOpen] = useState<string>();
  const s = r.site;
  const targets = (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-4 border-b border-line p-5">
      <Target
        title="Preview"
        about="Where changes are looked at first. Hidden from search engines. Never touches their own domain."
        address={
          s.previewDeploy ? (
            <Out href={s.previewDeploy.url} />
          ) : (
            <span className="text-muted">{s.slug}.morgannstovold.com</span>
          )
        }
        last={s.previewDeploy}
        action="Deploy preview"
        busy={running("preview")}
        disabled={!r.canDeploy || !s.slug}
        onDeploy={() => deploy("preview")}
      />
      <Target
        title="Production"
        about="Their own domain, the site the public sees. Changes only when this is pressed."
        address={
          s.domain ? (
            s.liveDeploy ? (
              <Out href={s.liveDeploy.url} />
            ) : (
              <span className="text-muted">www.{s.domain}</span>
            )
          ) : (
            <span className="text-muted">No domain yet. Add one on the Domain tab.</span>
          )
        }
        last={s.liveDeploy}
        action="Deploy production"
        busy={running("live")}
        disabled={!r.canDeploy || !s.domain}
        onDeploy={() => deploy("live")}
      />
    </div>
  );
  if (r.deploys.length === 0)
    return (
      <>
        {targets}
        <Empty icon={<Rocket />} title="No deploys recorded yet">
          Every deploy from now on is listed here with its steps and its log, whether it was started here or by a push.
          {!r.canDeploy && " Deploying from here works on the deployed Studio, which holds the GitHub token."}
        </Empty>
      </>
    );
  return (
    <>
      {targets}
      <ul>
        {r.deploys.map((d) => (
          <li key={d.id} className="border-b border-line">
            <button
              type="button"
              aria-expanded={open === d.id}
              onClick={() => setOpen(open === d.id ? undefined : d.id)}
              className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-sunken"
            >
              <span className="w-24 shrink-0">
                <Tag tone={STATE[d.status].tone} dot>
                  {STATE[d.status].label}
                </Tag>
              </span>
              <span className="w-20 shrink-0 font-medium">{d.stage === "preview" ? "Preview" : "Production"}</span>
              <span className="min-w-0 flex-1 truncate text-muted">
                {d.status === "passed" && d.pages != null
                  ? `${d.pages} pages${d.url ? ` at ${host(d.url)}` : ""}`
                  : d.status === "failed"
                    ? "Open to see which step stopped it"
                    : d.status === "lost"
                      ? "The job never reported back"
                      : "About two minutes"}
              </span>
              {d.scores && <Scores scores={d.scores} />}
              {d.commit && <span className="font-mono text-xs text-muted max-xl:hidden">{d.commit.slice(0, 7)}</span>}
              <span className="shrink-0 text-right text-xs text-muted">
                {mid(ago(d.startedAt))}
                {d.endedAt ? `, ${Math.max(1, Math.round((d.endedAt - d.startedAt) / 1000))}s` : ""}
              </span>
            </button>
            {open === d.id && <DeployLog deploy={d} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function DeployLog({ deploy: d }: { deploy: Deploy }) {
  const log = useQuery({
    queryKey: ["deploy-log", d.id, d.status],
    queryFn: () => getDeployLog({ data: { id: d.id } }),
    enabled: !!d.run,
    retry: false,
    refetchInterval: busy(d) ? 5000 : false,
  });
  return (
    <div className="bg-sunken px-5 py-4 text-sm">
      <p className="text-xs text-muted">
        Started {d.by === "studio" ? "from Studio" : "by a push to the sites repository"}
        {d.run && (
          <>
            {" · "}
            <a href={log.data?.url ?? d.run} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              Open on GitHub
            </a>
          </>
        )}
      </p>
      {!d.run ? (
        <p className="mt-2 text-muted">The job has not reported in yet.</p>
      ) : log.isError ? (
        <p className="mt-2 text-red-fg">{problemText(log.error)}</p>
      ) : !log.data ? (
        <output className="mt-3 block space-y-3" aria-label="Loading the log">
          <span className="flex gap-4">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
          </span>
          <Skeleton className="h-48 rounded-lg" />
        </output>
      ) : (
        <>
          <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {log.data.steps.map((step) => (
              <li key={step.name} className="flex items-center gap-1.5">
                {step.result === "success" ? (
                  <Check className="size-3.5 text-green-fg" />
                ) : step.result === "failure" ? (
                  <X className="size-3.5 text-red-fg" />
                ) : step.result === null ? (
                  <LoaderCircle className="size-3.5 animate-spin text-blue-fg" />
                ) : (
                  <span className="size-3.5 text-center text-muted">·</span>
                )}
                <span
                  className={
                    step.result === "failure"
                      ? "font-medium text-red-fg"
                      : step.result === "skipped"
                        ? "text-muted"
                        : ""
                  }
                >
                  {step.name}
                </span>
              </li>
            ))}
          </ol>
          {log.data.tail && (
            <pre className="mt-3 max-h-96 overflow-auto rounded-lg border border-line bg-surface p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-2">
              {log.data.tail}
            </pre>
          )}
        </>
      )}
    </div>
  );
}

// ── Domain ────────────────────────────────────────────────────────────────────────────────────────

function Step({ done, busy: looking, children }: { done: boolean | undefined; busy?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 py-1.5 text-sm">
      <span
        className={cx(
          "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full",
          done ? "bg-accent text-on-accent" : "bg-hover text-muted",
        )}
      >
        {done ? (
          <Check className="size-3" />
        ) : done === false ? (
          <X className="size-3" />
        ) : looking ? (
          <LoaderCircle className="size-3 animate-spin" />
        ) : null}
      </span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function Domain({ r, running, deploy }: { r: Loaded; running: boolean; deploy: () => void }) {
  const s = r.site;
  const queries = useQueryClient();
  const check = useMutation({
    mutationFn: () => checkSiteDomain({ data: { id: s.id } }),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ["sites"] }),
    onError: (error) => toast(problemText(error), true),
  });
  const set = useMutation({
    mutationFn: (domain: string) => setSiteDomain({ data: { id: s.id, domain } }),
    onSuccess: ({ domain }) => toast(`Deploying for ${domain}.`),
    onError: (error) => toast(problemText(error), true),
    onSettled: () => queries.invalidateQueries({ queryKey: ["sites"] }),
  });
  const cloud = useQuery({
    queryKey: ["hostname", s.id, s.domain, s.liveDeploy?.at],
    queryFn: () => getHostname({ data: { id: s.id } }),
    enabled: !!s.domain,
    retry: false,
  });
  const state = check.data ?? s.health ?? undefined;
  // The deploy that is live was built for the domain on the record. After a change of domain it is not, yet.
  const current = !!s.domain && !!s.liveDeploy && new URL(s.liveDeploy.url).hostname === `www.${s.domain}`;
  const [removing, setRemoving] = useState(false);
  const remove = useAct(() => removeSiteDomain({ data: { id: s.id } }), {
    done: ({ domain }) => `${domain} removed. The live site comes down in about a minute.`,
  });
  const again = () => {
    check.mutate();
    void cloud.refetch();
  };
  return (
    <div className="max-w-2xl p-6">
      <Row label="Domain">
        <Editable
          label="Domain"
          value={s.domain}
          placeholder={r.canDeploy ? "example.com, when they have paid" : "Needs the deployed Studio"}
          onSave={(domain) => domain && domain !== s.domain && set.mutate(domain)}
        />
      </Row>
      {!s.domain ? (
        <p className="mt-2 text-sm text-muted">
          Typing a domain deploys the site for it and registers its <span className="font-mono text-xs">www</span>{" "}
          address with Cloudflare. Nothing changes for visitors until the client adds one record at their domain
          company. This is the only place a domain is typed.
        </p>
      ) : (
        <>
          <div className="mt-5 flex items-center justify-between">
            <h2 className="font-semibold">Connection</h2>
            <Button icon={<RefreshCw />} disabled={check.isPending || cloud.isFetching} onClick={again}>
              {check.isPending ? "Checking" : "Check now"}
            </Button>
          </div>
          <ul className="mt-1">
            <Step done={current ? true : running || set.isPending ? undefined : false}>
              Built and deployed for www.{s.domain}
              {!current &&
                (running || set.isPending ? (
                  <span className="text-muted"> (deploying now)</span>
                ) : (
                  <button
                    type="button"
                    disabled={!r.canDeploy}
                    onClick={deploy}
                    className="ml-2 text-accent hover:underline"
                  >
                    Deploy it
                  </button>
                ))}
            </Step>
            <Step done={cloud.data ? cloud.data.registered : undefined} busy={cloud.isFetching}>
              Registered with Cloudflare
              {cloud.data?.registered && (
                <span className="text-muted">
                  {" "}
                  (address {cloud.data.status.replaceAll("_", " ")}, certificate{" "}
                  {cloud.data.certificate.replaceAll("_", " ")})
                </span>
              )}
              {cloud.isError && <span className="text-muted"> ({problemText(cloud.error)})</span>}
              {cloud.data?.registered &&
                cloud.data.problems.map((problem) => (
                  <span key={problem} className="block text-xs text-red-fg">
                    {problem}
                  </span>
                ))}
            </Step>
            <Step done={state && state.record === "right"} busy={check.isPending}>
              Their <span className="font-mono text-xs">www</span> record points at us
              {state?.record === "other" && <span className="text-muted"> (now: {state.pointsAt})</span>}
            </Step>
            <Step done={state?.up} busy={check.isPending}>
              The site answers at www.{s.domain}
            </Step>
            <Step done={state?.forwards} busy={check.isPending}>
              {s.domain} without www forwards to https://www.{s.domain}
            </Step>
          </ul>
          <p className="mt-1 text-xs text-muted">
            {state ? `Checked ${mid(ago(state.at))}. Studio looks again every few minutes.` : "Not checked yet."}
          </p>

          {state?.problem && (
            <p
              className={cx(
                "mt-3 rounded-lg px-3 py-2 text-sm",
                state.problem.severity === "down" ? "bg-red-bg text-red-fg" : "bg-amber-bg text-amber-fg",
              )}
            >
              <span className="font-medium">{CAUSES[state.problem.cause].label}.</span> {state.problem.detail}{" "}
              {CAUSES[state.problem.cause].yours
                ? "This one is ours to fix."
                : "This is at the client's domain company."}
            </p>
          )}

          <h2 className="mt-6 font-semibold">Problems this site has had</h2>
          {r.incidents.length === 0 ? (
            <p className="mt-1 text-sm text-muted">None in the last year.</p>
          ) : (
            <div className="mt-1">
              <Incidents list={r.incidents} />
            </div>
          )}

          <h2 className="mt-6 font-semibold">What the client does at their domain company</h2>
          <div className="mt-2 overflow-x-auto rounded-xl shadow-card">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Value</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                <tr className="border-b border-line">
                  <td className="px-3 py-2">CNAME</td>
                  <td className="px-3 py-2">www</td>
                  <td className="px-3 py-2">
                    <button type="button" className="hover:underline" onClick={() => copy(SITES_TARGET)}>
                      {SITES_TARGET}
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2">Forward</td>
                  <td className="px-3 py-2">{s.domain}</td>
                  <td className="px-3 py-2">https://www.{s.domain}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            Their domain's records are theirs, so Studio shows what is there and cannot change it. Their email is not
            touched.
          </p>
          <div className="mt-4">
            {r.portalUrl ? (
              <Button icon={<Copy />} onClick={() => copy(r.portalUrl!, "Client page link copied")}>
                Copy the client's page link
              </Button>
            ) : (
              <p className="text-xs text-muted">
                The client has no page yet. Make one on the company's page; it walks them through these two records.
              </p>
            )}
          </div>
          <div className="mt-8 border-t border-line pt-5">
            <Button look="danger" disabled={remove.isPending} onClick={() => setRemoving(true)}>
              Remove this domain
            </Button>
            <p className="mt-2 text-sm text-muted">
              Takes the site off www.{s.domain} and back to its preview. The client's own records at their domain
              company are theirs to remove.
            </p>
          </div>
          <Confirm
            open={removing}
            onClose={() => setRemoving(false)}
            title={`Remove ${s.domain}?`}
            text={`The site stops answering at www.${s.domain}, and its deploys, checks and problems on that domain are deleted. The preview stays.`}
            action="Remove domain"
            onConfirm={() => remove.mutate(undefined)}
          />
        </>
      )}
    </div>
  );
}

// ── Content ───────────────────────────────────────────────────────────────────────────────────────

const KINDS = [
  ["posts", "Blog", "post", "post"],
  ["albums", "Gallery", "album", "album"],
  ["events", "Events", "event", "event"],
  ["sponsors", "Sponsors", "sponsor", null],
] as const;
const ENTRY_STATE = {
  draft: "Draft",
  changed: "Changes not published",
  scheduled: "Scheduled",
  live: "On the site",
} as const;

/**
 * Opens a page of the site's editor as you. The tab is opened at the click, which browsers allow, and pointed at the
 * editor once this browser is marked as you: opened after the wait, it would be stopped as a pop-up.
 */
function useEditor(siteId: string) {
  return (path: string) => {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    openSiteEditor({ data: { siteId } }).then(
      (url) => {
        if (tab) tab.location.href = url + path;
        else window.location.href = url + path;
      },
      (error: unknown) => {
        tab?.close();
        toast(error instanceof Error ? error.message : "The editor could not be opened.", true);
      },
    );
  };
}

/** The site's blog, gallery, events and sponsors, each entry a click from its editor. */
function Content({ siteId }: { siteId: string }) {
  const open = useEditor(siteId);
  const { data: c } = useQuery({
    queryKey: ["site-content", siteId],
    queryFn: () => getSiteContent({ data: { siteId } }),
  });
  if (!c) return <div className="p-6 text-sm text-muted">Loading…</div>;
  const has = KINDS.filter(([kind]) => c.paths[kind]);
  if (!c.hasCompany)
    return (
      <p className="p-6 text-sm text-muted">Join this site to a company first. Its content belongs to the company.</p>
    );
  if (!has.length)
    return (
      <p className="max-w-xl p-6 text-sm leading-relaxed text-muted">
        This site has no blog, gallery, events or sponsors. If its plan has a page for one, fill that page in under
        Settings and it appears here.
      </p>
    );
  return (
    <div className="max-w-3xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          You edit as Studio, in the same editor the client uses. Changes go on the site when you publish.
        </p>
        <Button icon={<ExternalLink />} onClick={() => open("/content")}>
          Open the editor
        </Button>
      </div>
      {has.map(([kind, label, word, route]) => {
        const rows = c[kind];
        return (
          <section key={kind} className="mt-8">
            <div className="flex items-center justify-between gap-3 border-b border-line pb-2">
              <h2 className="text-sm font-medium">
                {label} <span className="font-normal text-muted tabular-nums">{rows.length}</span>
                <span className="ml-2 font-mono text-xs font-normal text-muted">{c.paths[kind]}</span>
              </h2>
              <Button onClick={() => open(`/content?tab=${kind}`)}>
                {kind === "sponsors" ? "Edit sponsors" : `New ${word}`}
              </Button>
            </div>
            {rows.length === 0 ? (
              <p className="py-3 text-sm text-muted">Nothing here yet.</p>
            ) : (
              <ul>
                {rows.map((row) => (
                  <li key={row.id} className="border-b border-line">
                    <button
                      type="button"
                      onClick={() => open(route ? `/${route}/${row.id}` : `/content?tab=${kind}`)}
                      className="flex w-full items-center justify-between gap-4 py-2.5 text-left text-sm hover:text-accent"
                    >
                      <span className="min-w-0 truncate">{row.title || "Untitled"}</span>
                      <span className="shrink-0 text-xs text-muted">
                        {ENTRY_STATE[row.state as keyof typeof ENTRY_STATE] ?? row.state} · {mid(ago(row.updatedAt))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ── Form messages ─────────────────────────────────────────────────────────────────────────────────

function Messages({ r, save }: { r: Loaded; save: (email: string) => void }) {
  const drop = useAct((id: string) => deleteMessage({ data: { id } }), { done: "Message deleted" });
  return (
    <>
      <div className="border-b border-line px-5 py-2">
        <Row label="Email a copy to">
          <Editable
            label="Email a copy to"
            value={r.site.notifyEmail}
            placeholder="Client's email address"
            onSave={save}
          />
        </Row>
      </div>
      {r.messages.length === 0 ? (
        <Empty icon={<MessageSquareText />} title="No messages yet">
          Messages sent through this site's contact form are kept here.
        </Empty>
      ) : (
        <ul>
          {r.messages.map((m) => (
            <li key={m.id} className="flex gap-3 border-b border-line px-5 py-4 text-sm">
              <Avatar round size={28} name={m.name || "Visitor"} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{m.name || "No name"}</span>
                  {m.email && (
                    <a href={`mailto:${m.email}`} className="text-muted hover:underline">
                      {m.email}
                    </a>
                  )}
                  <span className="ml-auto text-xs text-muted">{mid(ago(m.createdAt))}</span>
                  <button
                    type="button"
                    className="text-xs text-muted underline-offset-2 hover:text-ink hover:underline"
                    disabled={drop.isPending}
                    onClick={() => drop.mutate(m.id)}
                  >
                    Delete
                  </button>
                </p>
                <p className="mt-1 max-w-prose leading-relaxed break-words whitespace-pre-line text-ink-2">
                  {m.message}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ── Visitors ──────────────────────────────────────────────────────────────────────────────────────

const RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
] as const;

function Visitors({ r }: { r: Loaded }) {
  const s = r.site;
  const [where, setWhere] = useState<Stage>(s.liveDeploy ? "live" : "preview");
  const [days, setDays] = useState<(typeof RANGES)[number]["value"]>("30");
  const seen = useQuery({
    queryKey: ["visitors", s.id, where, days],
    queryFn: () => getVisitors({ data: { id: s.id, where, days: Number(days) } }),
    retry: false,
    staleTime: 60_000,
  });
  const total = (key: "views" | "visits") => seen.data?.byDay.reduce((sum, day) => sum + day[key], 0) ?? 0;
  const most = Math.max(1, ...(seen.data?.byDay.map((day) => day.views) ?? []));
  return (
    <div className="max-w-3xl p-6">
      <div className="flex flex-wrap items-center gap-2">
        {s.domain && (
          <Segmented
            label="Address"
            value={where}
            onPick={setWhere}
            options={[
              { value: "live", label: "Own domain" },
              { value: "preview", label: "Preview" },
            ]}
          />
        )}
        <Segmented label="Period" value={days} onPick={setDays} options={RANGES} />
      </div>
      {seen.isError ? (
        <p className="mt-4 text-sm text-red-fg">{problemText(seen.error)}</p>
      ) : !seen.data ? (
        <div className="mt-5">
          <VisitorsLoading />
        </div>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted">
            {seen.data.host}, people only. Counted by Cloudflare without cookies.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:max-w-sm">
            <div className="rounded-xl p-4 shadow-card">
              <p className="text-xs text-muted">Visits</p>
              <p className="mt-1 font-serif text-3xl tabular-nums">{total("visits").toLocaleString()}</p>
            </div>
            <div className="rounded-xl p-4 shadow-card">
              <p className="text-xs text-muted">Page views</p>
              <p className="mt-1 font-serif text-3xl tabular-nums">{total("views").toLocaleString()}</p>
            </div>
          </div>
          {seen.data.byDay.length === 0 ? (
            <p className="mt-6 text-sm text-muted">Nobody has visited this address in that time.</p>
          ) : (
            <>
              <h2 className="mt-6 font-semibold">Page views by day</h2>
              <div className="mt-3 flex h-32 items-end gap-px">
                <span className="sr-only">Page views by day, {total("views")} in all.</span>
                {seen.data.byDay.map((day) => (
                  <div
                    key={day.key}
                    title={`${day.key}: ${day.views} views, ${day.visits} visits`}
                    className="max-w-10 min-w-1 flex-1 rounded-t-sm bg-accent/80 hover:bg-accent"
                    style={{ height: `${Math.max(2, (day.views / most) * 100)}%` }}
                  />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs text-muted">
                <span>{seen.data.byDay[0]!.key}</span>
                <span>{seen.data.byDay.at(-1)!.key}</span>
              </div>
              <div className="mt-6 grid gap-6 sm:grid-cols-2">
                <Top10 title="Pages" rows={seen.data.byPage} />
                <Top10 title="Came from" rows={seen.data.byReferer} blank="Typed in or unknown" />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Top10({ title, rows, blank = "" }: { title: string; rows: { key: string; views: number }[]; blank?: string }) {
  return (
    <div>
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-2 divide-y divide-line text-sm">
        {rows.map((row) => (
          <li key={row.key} className="flex justify-between gap-3 py-1.5">
            <span className="truncate">{row.key || blank}</span>
            <span className="text-muted tabular-nums">{row.views.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
