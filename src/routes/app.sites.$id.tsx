import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, ChevronRight, Copy, Globe, MoreHorizontal, RefreshCw, Rocket, X } from "lucide-react";
import { useState } from "react";

import { useDelete, useSave } from "~/components/records.ts";
import { Top } from "~/components/shell.tsx";
import { Block, copy, Deployed } from "~/components/site.tsx";
import {
  Avatar,
  Button,
  Confirm,
  Editable,
  Failed,
  Loading,
  Menu,
  MenuItem,
  Pick,
  Toggle,
  problemText,
  toast,
} from "~/components/ui.tsx";
import { ago, mid } from "~/lib/format.ts";
import { SITE_STATUS } from "~/lib/plans.ts";
import { SITES_TARGET } from "~/lib/portal.ts";
import { load } from "~/lib/queries.ts";
import { checkSiteDomain, deploySite, type getSite, setSiteDomain } from "~/server/fns.ts";

export const Route = createFileRoute("/app/sites/$id")({ component: SitePage });

type Loaded = Awaited<ReturnType<typeof getSite>>;
const row = "grid min-h-8 grid-cols-[9rem_1fr] items-center gap-2 text-sm";

function SitePage() {
  const { id } = Route.useParams();
  // After a deploy is started, look again every 15 seconds for five minutes: the job's note updates the record.
  const [watching, setWatching] = useState(0);
  const found = useQuery({ ...load.site(id), refetchInterval: Date.now() < watching ? 15_000 : false });
  const watch = () => setWatching(Date.now() + 5 * 60_000);
  const deploy = useDeploy(id, watch);
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const edit = useSave("sites");
  const remove = useDelete("sites", "Site deleted", () => void navigate({ to: "/app/sites" }));
  const s = found.data?.site;
  const update = (values: Record<string, unknown>) => edit.mutate({ id, values });
  const save = (key: string) => (value: string) => update({ [key]: value || null });
  return (
    <>
      <Top
        icon={<Globe />}
        title={s?.name ?? "Site"}
        trail={
          <>
            <Link to="/app/sites" className="text-sm text-muted hover:text-ink max-sm:hidden">
              Sites
            </Link>
            <ChevronRight className="size-3.5 shrink-0 text-muted max-sm:hidden" />
          </>
        }
      >
        {s && (
          <>
            <Pick label="Status" value={s.status} options={SITE_STATUS} onPick={save("status")} />
            <Menu trigger={<Button look="ghost" aria-label="Site options" icon={<MoreHorizontal />} />}>
              <MenuItem danger onSelect={() => setDeleting(true)}>
                Delete site
              </MenuItem>
            </Menu>
          </>
        )}
      </Top>
      {found.isError ? (
        <Failed error={found.error} />
      ) : !found.data || !s ? (
        <Loading />
      ) : (
        <div className="overflow-y-auto">
          <div className="mx-auto max-w-3xl">
            <Block
              title="Where it is served"
              action={
                <Button
                  icon={<Rocket />}
                  disabled={deploy.isPending || !found.data.canDeploy || !s.slug}
                  onClick={() => deploy.mutate("preview")}
                >
                  Deploy preview
                </Button>
              }
            >
              <div className={row}>
                <span className="text-muted">Company</span>
                {s.companyId ? (
                  <Link
                    to="/app/companies/$id"
                    params={{ id: s.companyId }}
                    search={{ tab: "site" }}
                    className="w-fit text-accent hover:underline"
                  >
                    {found.data.companyName}
                  </Link>
                ) : (
                  <span className="text-muted">None</span>
                )}
              </div>
              <div className={row}>
                <span className="text-muted">Name on the site</span>
                <Editable label="Name" value={s.name} onSave={(name) => name && update({ name })} />
              </div>
              <div className={row}>
                <span className="text-muted">Preview name</span>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-xs">{s.slug ?? "none"}</span>
                  <span className="text-xs text-muted">
                    The site's folder, preview address and form address. It is not changed here.
                  </span>
                </span>
              </div>
              <Deployed label="Preview" deploy={s.previewDeploy} />
              <Deployed label="Own domain" deploy={s.liveDeploy} />
              {!found.data.canDeploy && (
                <p className="mt-2 text-sm text-muted">
                  Deploying from here works on the deployed Studio, which holds the GitHub token.
                </p>
              )}
              {s.previewDeploy && (
                <div className={row}>
                  <span className="text-muted">Replace design</span>
                  <span className="flex items-center gap-2.5">
                    <Toggle
                      label="Show the preview in place of the early design"
                      on={s.replacesDesign}
                      onChange={(replacesDesign) => update({ replacesDesign })}
                    />
                    <span className="text-xs text-muted">
                      {s.replacesDesign
                        ? "The link they were sent now opens this preview"
                        : "The link they were sent still opens the early design"}
                    </span>
                  </span>
                </div>
              )}
            </Block>
            <Domain loaded={found.data} watch={watch} />
            <Block title={`Form messages${found.data.messages.length ? ` (${found.data.messages.length})` : ""}`}>
              <div className={row}>
                <span className="text-muted">Email a copy to</span>
                <Editable
                  label="Email a copy to"
                  value={s.notifyEmail}
                  placeholder="Client's email address"
                  onSave={save("notifyEmail")}
                />
              </div>
              {found.data.messages.length === 0 ? (
                <p className="mt-2 text-sm text-muted">
                  Nothing yet. Messages sent through this site's contact form are kept here.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-line rounded-xl shadow-card">
                  {found.data.messages.map((m) => (
                    <li key={m.id} className="flex gap-3 px-4 py-3 text-sm">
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
                        </p>
                        <p className="mt-1 max-w-prose leading-relaxed break-words whitespace-pre-line text-ink-2">
                          {m.message}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Block>
            <Block title="Working on it">
              <div className={row}>
                <span className="text-muted">Working by hand</span>
                <span className="flex items-center gap-2.5">
                  <Toggle label="Working by hand" on={s.byHand} onChange={(byHand) => update({ byHand })} />
                  <span className="text-xs text-muted">
                    {s.byHand ? "Automated work must leave this site alone" : "Off"}
                  </span>
                </span>
              </div>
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
            </Block>
          </div>
        </div>
      )}
      {s && (
        <Confirm
          open={deleting}
          onClose={() => setDeleting(false)}
          title={`Delete ${s.name}?`}
          text="This removes the record and its form messages from Studio. The code and the live site are not touched. This cannot be undone."
          action="Delete site"
          onConfirm={() => remove.mutate([s.id])}
        />
      )}
    </>
  );
}

function Step({ done, children }: { done: boolean | undefined; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 py-1.5 text-sm">
      <span
        className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ${done ? "bg-accent text-white" : "bg-sunken text-muted"}`}
      >
        {done ? <Check className="size-3" /> : done === false ? <X className="size-3" /> : null}
      </span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** Starts a deploy and says so. The page then looks again every 15 seconds for the job's note. */
function useDeploy(id: string, watch: () => void) {
  return useMutation({
    mutationFn: (stage: "preview" | "live") => deploySite({ data: { id, stage } }),
    onSuccess: () => {
      toast("Deploy started. It takes about two minutes.");
      watch();
    },
    onError: (error) => toast(problemText(error), true),
  });
}

/** The client's own domain: set it, see whether it is connected, and get the link to send them. */
function Domain({ loaded: { site: s, portalUrl, canDeploy }, watch }: { loaded: Loaded; watch: () => void }) {
  const queries = useQueryClient();
  const check = useMutation({
    mutationFn: () => checkSiteDomain({ data: { id: s.id } }),
    onSuccess: () => void queries.invalidateQueries(),
    onError: (error) => toast(problemText(error), true),
  });
  const set = useMutation({
    mutationFn: (domain: string) => setSiteDomain({ data: { id: s.id, domain } }),
    onSuccess: ({ domain }) => {
      toast(`Deploying for ${domain}. It takes about two minutes.`);
      watch();
      void queries.invalidateQueries();
    },
    onError: (error) => toast(problemText(error), true),
  });
  const deploy = useDeploy(s.id, watch);
  const state = check.data;
  // The deploy that is live was built for the domain on the record. After a change of domain it is not, yet.
  const deployedFor = s.liveDeploy ? new URL(s.liveDeploy.url).hostname.replace(/^www\./, "") : null;
  const current = !!s.domain && deployedFor === s.domain;
  return (
    <Block
      title="Own domain"
      action={
        s.domain && (
          <Button icon={<RefreshCw />} disabled={check.isPending} onClick={() => check.mutate()}>
            {check.isPending ? "Checking" : "Check now"}
          </Button>
        )
      }
    >
      <div className={row}>
        <span className="text-muted">Domain</span>
        <Editable
          label="Domain"
          value={s.domain}
          placeholder={canDeploy ? "example.com, when they have paid" : "Needs Studio's GitHub token"}
          onSave={(domain) => domain && domain !== s.domain && set.mutate(domain)}
        />
      </div>
      {!s.domain ? (
        <p className="mt-1 text-sm text-muted">
          Typing a domain deploys the site for it and registers <code className="font-mono text-xs">www</code> with
          Cloudflare. Nothing changes for visitors until the client adds one record at their domain company.
        </p>
      ) : (
        <>
          <ul className="mt-2">
            <Step done={current ? true : set.isPending || deploy.isPending ? undefined : false}>
              The site is deployed for www.{s.domain}
              {!current && (
                <button
                  type="button"
                  disabled={deploy.isPending || !canDeploy}
                  onClick={() => deploy.mutate("live")}
                  className="ml-2 text-accent hover:underline disabled:opacity-50"
                >
                  Deploy it
                </button>
              )}
            </Step>
            <Step done={state && state.record === "right"}>
              The client's <code className="font-mono text-xs">www</code> record points at{" "}
              <code className="font-mono text-xs">{SITES_TARGET}</code>
              {state?.record === "other" && <span className="text-muted"> (now: {state.pointsAt})</span>}
            </Step>
            <Step done={state?.up}>The site answers at www.{s.domain}</Step>
            <Step done={state?.forwards}>
              {s.domain} without www forwards to https://www.{s.domain}
            </Step>
          </ul>
          {!state && <p className="mt-1 text-xs text-muted">Press Check now to look at the last three.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {portalUrl ? (
              <Button icon={<Copy />} onClick={() => copy(portalUrl, "Client page link copied")}>
                Copy the client's page link
              </Button>
            ) : (
              <span className="text-xs text-muted">
                The client has no page yet. Make one on the company's page; it shows them these steps.
              </span>
            )}
            {current && (
              <Button icon={<Rocket />} disabled={deploy.isPending || !canDeploy} onClick={() => deploy.mutate("live")}>
                Deploy again
              </Button>
            )}
          </div>
        </>
      )}
    </Block>
  );
}
