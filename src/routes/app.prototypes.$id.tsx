import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronRight,
  Copy,
  ExternalLink,
  ImagePlus,
  Images,
  Monitor,
  Scale,
  MoreHorizontal,
  Share,
  Smartphone,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useRef, useState } from "react";

import { websiteUrl } from "~/components/lead.tsx";
import { type Device, Preview } from "~/components/prototype.tsx";
import { Top } from "~/components/shell.tsx";
import { copy } from "~/components/site.tsx";
import {
  Button,
  ButtonLink,
  Checkbox,
  Confirm,
  cx,
  Failed,
  Loading,
  Menu,
  MenuItem,
  MenuLine,
  Segmented,
  Tag,
  Textarea,
  toast,
  useAct,
} from "~/components/ui.tsx";
import { Working } from "~/components/working.tsx";
import { type Activity, nothing, STEPS } from "~/lib/activity.ts";
import { type Build, runBuild, stepOf, useBuild } from "~/lib/builds.ts";
import { ago, day, hostOf, money, onlyHere } from "~/lib/format.ts";
import { adviceFrom, type Judging, lessonsFrom, PASS } from "~/lib/prototype.ts";
import { load } from "~/lib/queries.ts";
import { addPhotos, choosePhotos, getPack, type getPrototype, setPrototype } from "~/server/fns.ts";

export const Route = createFileRoute("/app/prototypes/$id")({ component: StudioPage });

type Loaded = Awaited<ReturnType<typeof getPrototype>>;

const TABS = [
  { value: "change", label: "Change" },
  { value: "judges", label: "Judges" },
  { value: "details", label: "Details" },
] as const;
type Tab = (typeof TABS)[number]["value"];

const DEVICES = [
  {
    value: "desktop",
    label: (
      <>
        <Monitor /> <span className="max-sm:sr-only">Desktop</span>
      </>
    ),
  },
  {
    value: "phone",
    label: (
      <>
        <Smartphone /> <span className="max-sm:sr-only">Phone</span>
      </>
    ),
  },
] as const;

function StudioPage() {
  const { id } = Route.useParams();
  const one = useQuery(load.prototype(id));
  if (one.isError) return <Failed error={one.error} />;
  if (!one.data) return <Loading />;
  return <Studio key={id} p={one.data} />;
}

function Studio({ p }: { p: Loaded }) {
  const queries = useQueryClient();
  const navigate = useNavigate();
  const build = useBuild(p.id);
  const [device, setDevice] = useState<Device>("desktop");
  const [picked, setPicked] = useState<number>();
  const [deleting, setDeleting] = useState(false);
  const act = useAct((input: Parameters<typeof setPrototype>[0]["data"]) => setPrototype({ data: input }));
  const remove = useAct(() => setPrototype({ data: { id: p.id, action: "delete" } }), {
    done: "Prototype deleted",
    after: () => void navigate({ to: "/app/prototypes" }),
  });

  const [choosing, setChoosing] = useState(false);
  const [tab, setTab] = useState<Tab>("change");
  // Advice from the judges, put into the request box for you to edit before anything is changed.
  const [seed, setSeed] = useState({ n: 0, text: "", fresh: false });
  // A build started elsewhere, or before a reload, is followed from what the server has written down.
  const elsewhere = p.working && !build;
  const story = useQuery({ ...load.story(p.id), enabled: elsewhere });
  const now: Activity | undefined = build
    ? build.problem
      ? undefined
      : build
    : elsewhere
      ? (story.data ?? nothing(p.buildingAt ?? Date.now()))
      : undefined;
  const working = !!now;
  const newest = p.versions[0];
  // The page stays in view while a small change is made to it.
  const changing = !!newest && now?.plan[0] === STEPS.change;
  const version = p.versions.find((v) => v.number === picked) ?? newest;
  const shared = version && p.sharedVersion === version.number;
  const expired = p.expiresAt < Date.now();

  const run = async (request: string, fresh: boolean, resume = false): Promise<boolean> => {
    const number = await runBuild(p.id, { request, fresh, resume }, newest?.number ?? 0);
    await queries.invalidateQueries();
    if (!number) return false;
    setPicked(number);
    toast(
      resume
        ? `Version ${number} is checked`
        : number === 1
          ? `${p.companyName}'s prototype is ready`
          : `Version ${number} is ready`,
    );
    return true;
  };
  const share = (number: number) =>
    act.mutate(
      { id: p.id, action: "share", version: number },
      {
        onSuccess: () =>
          copy(p.url, onlyHere(p.url) ? "Link copied. It opens on this computer only." : "Shared. The link is copied."),
      },
    );

  return (
    <>
      <Top
        trail={
          <>
            <Link to="/app/prototypes" className="text-sm text-muted hover:text-ink max-sm:hidden">
              Prototypes
            </Link>
            <ChevronRight className="size-3.5 shrink-0 text-muted max-sm:hidden" />
          </>
        }
        title={p.companyName}
      >
        {version && <Segmented label="Screen size" value={device} onPick={setDevice} options={DEVICES} />}
        {version && (
          <ButtonLink newTab href={`/c/${p.token}?v=${version.number}`} icon={<ExternalLink />}>
            <span className="max-md:sr-only">Open in new tab</span>
          </ButtonLink>
        )}
        {version && !working && (
          <>
            {shared && !expired ? (
              <Button icon={<Copy />} onClick={() => copy(p.url, "Link copied")}>
                <span className="max-sm:sr-only">Copy link</span>
              </Button>
            ) : (
              <Button look="primary" icon={<Share />} busy={act.isPending} onClick={() => share(version.number)}>
                Share<span className="max-sm:sr-only"> version {version.number}</span>
              </Button>
            )}
          </>
        )}
        <Menu trigger={<Button look="ghost" aria-label="Prototype options" icon={<MoreHorizontal />} />}>
          <MenuItem
            onSelect={() =>
              void navigate({ to: "/app/companies/$id", params: { id: p.companyId }, search: { tab: "site" } })
            }
          >
            Open company
          </MenuItem>
          {version && (
            <MenuItem onSelect={() => act.mutate({ id: p.id, action: "extend" })}>Keep for 30 more days</MenuItem>
          )}
          {p.sharedVersion && (
            <MenuItem onSelect={() => act.mutate({ id: p.id, action: "unshare" })}>Stop sharing</MenuItem>
          )}
          <MenuLine />
          <MenuItem danger disabled={working} onSelect={() => setDeleting(true)}>
            Delete prototype
          </MenuItem>
        </Menu>
      </Top>
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-sunken p-4 max-lg:h-[70vh] max-lg:flex-none">
          {(p.held || choosing) && !working ? (
            <PhotoPicker p={p} run={run} onClose={() => setChoosing(false)} />
          ) : now && !now.html && !changing ? (
            <div className="m-auto max-h-full w-full max-w-xl overflow-y-auto rounded-xl bg-surface p-5 shadow-card">
              <Working now={now} token={p.token} />
            </div>
          ) : version || working ? (
            <Preview
              device={device}
              drawing={now?.html ?? ""}
              base={`/c/${p.token}`}
              src={version && `/c/${p.token}?v=${version.number}`}
            />
          ) : (
            <div className="m-auto max-w-sm text-center">
              <Sparkles className="mx-auto mb-3 size-5 text-accent" />
              <p className="font-semibold">Nothing designed yet</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                {p.website
                  ? `Claude will read ${hostOf(p.website)} and design a new home page from what it finds there.`
                  : "There is no website to read, so say what they do and Claude will design from that."}
              </p>
            </div>
          )}
        </div>
        <aside className="flex w-[clamp(23rem,30vw,36rem)] shrink-0 flex-col overflow-y-auto border-l border-line max-lg:w-full max-lg:overflow-visible max-lg:border-t max-lg:border-l-0">
          {version && (
            <>
              <Board
                p={p}
                version={version}
                newest={version === newest}
                expired={expired}
                onJudges={() => setTab("judges")}
              />
              <div className="sticky top-0 z-10 border-b border-line bg-surface px-5 py-2.5 max-lg:static">
                <Segmented label="What to show" value={tab} onPick={setTab} options={TABS} />
              </div>
            </>
          )}
          <div className={tab === "change" || !version ? "contents" : "hidden"}>
            <Ask
              key={seed.n}
              seed={seed.text}
              seedFresh={seed.fresh}
              p={p}
              working={working}
              run={run}
              first={!newest}
              build={build}
              now={now}
            />
            {now && (now.html || changing) && (
              <section className="border-b border-line px-5 py-5">
                <Working now={now} token={p.token} />
              </section>
            )}
            {p.unfinished && !working && (
              <section className="border-b border-line bg-amber-bg px-5 py-5 text-sm">
                <h2 className="mb-2 font-serif text-[1.0625rem] font-normal tracking-tight">
                  Version {p.unfinished.version} is unfinished
                </h2>
                <p className="leading-relaxed text-ink-2">
                  {p.unfinished.why} The page is saved as Claude first built it, without the check on six screen sizes
                  or the fixes that follow.
                </p>
                <Button className="mt-3" look="primary" disabled={!p.claude} onClick={() => void run("", false, true)}>
                  Continue the build
                </Button>
              </section>
            )}
            {version && (
              <section className="border-b border-line px-5 py-5 text-sm">
                <h2 className={EYEBROW}>What changed in version {version.number}</h2>
                <Notes key={version.number} text={version.summary} />
                {onlyHere(p.url) && <p className="mt-2 text-xs text-muted">The link opens on this computer only.</p>}
              </section>
            )}
            {p.versions.length > 1 && (
              <section className="border-b border-line px-5 py-5">
                <h2 className={EYEBROW}>History</h2>
                <ol className="relative ml-1.5 border-l border-line-2">
                  {p.versions.map((v) => (
                    <li key={v.number} className="relative pl-4">
                      <span
                        aria-hidden="true"
                        className={cx(
                          "absolute top-3.5 -left-[4.5px] size-2 rounded-full ring-4 ring-surface",
                          v === version ? "bg-brass" : "bg-line-2",
                        )}
                      />
                      <button
                        type="button"
                        aria-pressed={v === version}
                        onClick={() => setPicked(v.number)}
                        className={cx(
                          "flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm",
                          v === version ? "bg-hover" : "hover:bg-hover",
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className="font-medium">Version {v.number}</span>
                            <span className="text-xs text-muted">{ago(v.createdAt)}</span>
                          </span>
                          <span className="mt-0.5 line-clamp-1 text-ink-2">
                            {v.request || (v.number === 1 ? "First design" : "New design")}
                          </span>
                        </span>
                        {p.sharedVersion === v.number && <Tag tone="green">Shared</Tag>}
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
          {version && tab === "judges" && (
            <Judges
              p={p}
              version={version.number}
              newest={version === newest}
              working={working}
              onAdvice={(text, fresh) => {
                setSeed((old) => ({ n: old.n + 1, text, fresh }));
                setTab("change");
              }}
            />
          )}
          <div className={tab === "details" || !version ? "contents" : "hidden"}>
            {version && version.missing.length > 0 && (
              <section className="border-b border-line px-5 py-5 text-sm">
                <h2 className="mb-2 font-serif text-[1.0625rem] font-normal tracking-tight">To ask them</h2>
                <ul className="list-disc space-y-1 pl-4 leading-relaxed text-ink-2">
                  {version.missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </section>
            )}
            {version && p.sitePages.length > 0 && (
              <section className="border-b border-line px-5 py-5 text-sm">
                <h2 className="mb-2 font-serif text-[1.0625rem] font-normal tracking-tight">The real site</h2>
                <ul className="space-y-1 leading-relaxed text-ink-2">
                  {p.sitePages.map((page) => (
                    <li key={page.name}>
                      <span className="font-medium text-ink">{page.name}</span>
                      <span className="text-muted"> · {page.purpose}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3">
                  <Button
                    onClick={async () => {
                      const pack = await getPack({ data: { id: p.id, version: version.number } });
                      const file = URL.createObjectURL(
                        new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" }),
                      );
                      const link = Object.assign(document.createElement("a"), {
                        href: file,
                        download: `${hostOf(p.website) || "site"}-v${version.number}.json`,
                      });
                      link.click();
                      URL.revokeObjectURL(file);
                    }}
                  >
                    Download the build pack
                  </Button>
                </div>
              </section>
            )}
            {p.pagesRead !== null && (
              <section className="px-5 py-5 text-xs leading-relaxed text-muted">
                {p.idea && <p className="mb-2 line-clamp-3 text-sm text-ink-2">{p.idea}</p>}
                {p.pagesRead > 0
                  ? `Based on ${p.pagesRead} ${p.pagesRead === 1 ? "page" : "pages"} of ${hostOf(p.website)}. `
                  : p.website
                    ? "Their website could not be read. "
                    : ""}
                Claude cost so far: {money(Math.round(p.cents))}.{p.direction && ` Direction: ${p.direction}.`}
                {p.spent.length > 0 && (
                  <table className="mt-2 w-full tabular-nums">
                    <caption className="pb-1 text-left font-medium text-ink-2">
                      The newest version, step by step
                    </caption>
                    <tbody>
                      {p.spent.map((one, i) => (
                        <tr key={i}>
                          <td className="pr-2">{one.step}</td>
                          <td className="pr-2">{one.model}</td>
                          <td className="pr-2 text-right" title="Tokens read and written">
                            {Math.round(one.read / 100) / 10}k in, {Math.round(one.written / 100) / 10}k out
                          </td>
                          <td className="text-right">{Math.round(one.cents)}¢</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {!working && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {p.pictures.some((one) => one.kind === "photo") && (
                      <Button icon={<Images />} onClick={() => setChoosing(true)}>
                        Choose their photos
                      </Button>
                    )}
                    <AddPhotos id={p.id} />
                  </div>
                )}
                {p.pictures.length > 0 && (
                  <div className="mt-3 grid grid-cols-4 gap-1.5">
                    {p.pictures.map((one) => (
                      <img
                        key={one.n}
                        src={`/c/${p.token}/i/${one.n}`}
                        alt={
                          one.alt ||
                          { logo: "Their logo", photo: "One of their photos", stock: "A sample photo" }[one.kind]
                        }
                        title={
                          one.off
                            ? "You said not to use this one"
                            : one.kind === "stock"
                              ? `Sample photo: ${one.alt}`
                              : one.alt
                        }
                        className={cx("aspect-square w-full rounded-md bg-hover object-cover", one.off && "opacity-30")}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </aside>
      </div>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${p.companyName}'s prototype?`}
        text="Every version and the copies of their pictures are deleted, and the link stops working. This cannot be undone."
        action="Delete prototype"
        onConfirm={() => remove.mutate(undefined)}
      />
    </>
  );
}

/** Three judges who do not see each other's answers. A version passes only when every one gives it a 9 or a 10. */
const EYEBROW = "mb-2.5 text-xs font-medium tracking-wide text-muted uppercase";

/** Where this prototype stands, read at a glance: which version, what the judges said, who can see it, the cost. */
function Board({
  p,
  version,
  newest,
  expired,
  onJudges,
}: {
  p: Loaded;
  version: Loaded["versions"][number];
  newest: boolean;
  expired: boolean;
  onJudges: () => void;
}) {
  const judging: Judging | undefined = p.judged[version.number];
  const live = !!p.sharedVersion && !expired;
  const tile = "flex min-w-0 flex-col gap-1 bg-surface px-5 py-3.5 text-left";
  const figure = "truncate font-serif text-2xl leading-none tracking-tight tabular-nums";
  const under = "truncate text-xs text-muted";
  return (
    <div className="grid shrink-0 grid-cols-2 gap-px border-b border-line bg-line">
      <div className={tile}>
        <span className={under}>Version</span>
        <span className={figure}>
          {version.number}
          <span className="text-base text-muted"> of {p.versions.length}</span>
        </span>
        <span className={under}>
          {newest ? `Newest, ${ago(version.createdAt)}` : `An earlier one, ${ago(version.createdAt)}`}
        </span>
      </div>
      <button type="button" className={cx(tile, "hover:bg-hover")} onClick={onJudges}>
        <span className={under}>Judges</span>
        <span className={figure}>{judging ? judging.opinions.map((o) => o.score).join(" · ") : "–"}</span>
        <span className={cx("flex items-center gap-1.5 text-xs", judging ? "text-ink-2" : "text-muted")}>
          {judging && <span className={cx("size-1.5 rounded-full", judging.passed ? "bg-green-fg" : "bg-amber-fg")} />}
          {judging ? (judging.passed ? "Passed" : "Did not pass") : "Not judged yet"}
        </span>
      </button>
      <div className={tile}>
        <span className={under}>Client link</span>
        <span className={cx(figure, !live && "text-muted")}>
          {live ? `Version ${p.sharedVersion}` : expired && p.sharedVersion ? "Expired" : "Private"}
        </span>
        <span className={cx("flex items-center gap-1.5 text-xs", live ? "text-ink-2" : "text-muted")}>
          {live && <span className="size-1.5 rounded-full bg-green-fg" />}
          {live ? `Shared until ${day(p.expiresAt)}` : "Nobody else can see it"}
        </span>
      </div>
      <div className={tile}>
        <span className={under}>Claude cost</span>
        <span className={figure}>{money(Math.round(p.cents))}</span>
        {p.website ? (
          <a
            href={websiteUrl(p.website)}
            target="_blank"
            rel="noreferrer"
            className="truncate text-xs text-muted hover:text-ink"
          >
            Their site today ↗
          </a>
        ) : (
          <span className={under}>No site of their own</span>
        )}
      </div>
    </div>
  );
}

/** Claude's notes on a version: one point a line, the first few shown. */
function Notes({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const points = text.split(/(?<=[.!?])\s+(?=[A-Z"“])/).filter(Boolean);
  if (points.length === 0) return <p className="text-muted">No notes.</p>;
  const shown = all ? points : points.slice(0, 3);
  return (
    <>
      <ul className="space-y-1.5 leading-relaxed text-ink-2">
        {shown.map((point) => (
          <li key={point} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[0.6em] size-1 shrink-0 rounded-full bg-line-2" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
      {points.length > 3 && (
        <button
          type="button"
          className="mt-2 text-xs font-medium text-muted hover:text-ink"
          onClick={() => setAll(!all)}
        >
          {all ? "Show less" : `${points.length - 3} more`}
        </button>
      )}
    </>
  );
}

function Judges({
  p,
  version,
  newest,
  working,
  onAdvice,
}: {
  p: Loaded;
  version: number;
  newest: boolean;
  working: boolean;
  onAdvice: (text: string, fresh: boolean) => void;
}) {
  const judging: Judging | undefined = p.judged[version];
  // The work runs on the server by itself. This only starts it, and the page follows along.
  const judge = useAct(async () => {
    const answer = await fetch(`/api/prototypes/${p.id}/judge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version }),
    });
    if (!answer.ok) throw new Error(await answer.text());
  });
  const busy = judge.isPending || p.judging !== null;
  const advice = judging ? adviceFrom(judging) : "";
  // Patching has stopped helping once two rounds in a row fail. A fresh design can use what the judges learned.
  const failed = Object.values(p.judged).filter((one) => !one.passed).length;
  // A page with no faults and every judge within two of passing is close, and starting over would throw that away.
  const close = !!judging && judging.opinions.every((o) => o.score >= PASS - 2);
  const stuck = failed >= 2 && !!judging && !judging.passed && !close;
  return (
    <section className="border-b border-line px-5 py-5 text-sm">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="font-serif text-[1.0625rem] font-normal tracking-tight">Judges</h2>
        {judging && <Tag tone={judging.passed ? "green" : "amber"}>{judging.passed ? "Passed" : "Did not pass"}</Tag>}
      </div>
      {judging ? (
        <>
          <ul className="space-y-3">
            {judging.opinions.map((o) => (
              <li key={o.judge}>
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{o.judge}</span>
                  <span className={cx("font-semibold tabular-nums", o.score < PASS && "text-amber-fg")}>
                    {o.score} of 10
                  </span>
                </p>
                <p className="mt-0.5 leading-relaxed text-ink-2">{o.verdict}</p>
                {o.problems.length > 0 && (
                  <details className="mt-1.5 text-xs leading-relaxed text-muted">
                    <summary className="cursor-pointer font-medium text-ink-2 hover:text-ink">
                      {o.problems.length} {o.problems.length === 1 ? "thing" : "things"} to fix
                    </summary>
                    <ul className="mt-1.5 list-disc space-y-1.5 pl-4">
                      {o.problems.map((one) => (
                        <li key={one.where + one.fix}>
                          <span className="font-medium text-ink-2">
                            {one.weight === "taste" ? "Taste, " : one.weight === "fault" ? "Fault, " : ""}
                            {one.where}.
                          </span>{" "}
                          {one.fix}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Judged {ago(judging.at)} for {Math.round(judging.cents)}¢. Passes at {PASS} or more from all three.
          </p>
        </>
      ) : (
        <p className="leading-relaxed text-ink-2">
          An owner, a customer and a designer each score version {version} out of 10. About 20¢ and two minutes.
        </p>
      )}
      {busy && <p className="mt-2 text-xs text-muted">You can leave this page while they work.</p>}
      {p.judgeProblem && !busy && (
        <p className="mt-2 text-xs leading-relaxed text-red-fg">The last judging did not finish. {p.judgeProblem}</p>
      )}
      {stuck && (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          {failed} versions have not passed. A fresh design usually helps more than another fix.
        </p>
      )}
      {close && !judging?.passed && (
        <p className="mt-2 text-xs leading-relaxed text-muted">Close. No faults, only the few things listed above.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button icon={<Scale />} busy={busy} disabled={!p.claude || working} onClick={() => judge.mutate(undefined)}>
          {busy ? `Judging version ${p.judging ?? version}` : judging ? "Judge again" : "Judge this version"}
        </Button>
        {advice && newest && !working && (
          <Button look="primary" onClick={() => onAdvice(advice, false)}>
            Use their advice
          </Button>
        )}
        {stuck && !working && (
          <Button onClick={() => onAdvice(lessonsFrom(p.judged), true)}>Start over with what they learned</Button>
        )}
      </div>
    </section>
  );
}

function Ask({
  p,
  working,
  run,
  first,
  build,
  now,
  seed,
  seedFresh,
}: {
  p: Loaded;
  working: boolean;
  run: (request: string, fresh: boolean) => Promise<boolean>;
  first: boolean;
  build: Build | undefined;
  now: Activity | undefined;
  seed: string;
  seedFresh: boolean;
}) {
  const [text, setText] = useState(seed);
  const [fresh, setFresh] = useState(seedFresh);
  const [form, setForm] = useState(false);
  const problem = build?.problem ?? (build ? undefined : p.problem);
  const needsWords = first || fresh ? !p.website && !p.description : true;
  const go = async () => {
    const wishes = form ? `${text.trim()}\nInclude a contact form.`.trim() : text.trim();
    if (await run(wishes, first || fresh)) {
      setForm(false);
      setText("");
      setFresh(false);
    }
  };
  return (
    <section className="border-b border-line px-5 py-5">
      <label htmlFor="wishes" className="mb-2 block font-serif text-[1.0625rem] font-normal tracking-tight">
        {first ? "What should it be like?" : "What should change?"}
      </label>
      <Textarea
        id="wishes"
        rows={4}
        value={text}
        disabled={working}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          first
            ? needsWords
              ? "What they do, who they serve, and anything you know about them"
              : "Optional. For example: lead with their commercial work"
            : fresh
              ? "Optional. For example: warmer, with bigger photos"
              : "For example: make the phone number bigger, or add a photo of the workshop"
        }
      />
      <div className="mt-2 flex items-center gap-2 text-sm">
        <Checkbox label="Include a contact form" on={form} onChange={setForm} />
        <button type="button" tabIndex={-1} onClick={() => setForm(!form)}>
          Include a contact form
        </button>
      </div>
      {!first && (
        <div className="mt-2 flex items-center gap-2 text-sm">
          <Checkbox label="Start over with a new look" on={fresh} onChange={setFresh} />
          <button type="button" tabIndex={-1} onClick={() => setFresh(!fresh)}>
            Start over with a new look
          </button>
        </div>
      )}
      {problem && !working && (
        <p role="alert" className="mt-3 flex gap-2 rounded-lg bg-red-bg p-2.5 text-sm leading-relaxed text-red-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {problem}
        </p>
      )}
      <Button
        look="primary"
        className="mt-3 w-full"
        icon={<Sparkles />}
        busy={working}
        disabled={!p.claude || (needsWords && !text.trim() && (first || fresh || !form))}
        onClick={() => void go()}
      >
        {working ? stepOf(now) : first ? "Design it" : fresh ? "Design it again" : "Make the change"}
      </Button>
      {!p.claude ? (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          <Link to="/app/settings" search={{ tab: "connections" }} className="text-accent hover:underline">
            Connect Claude
          </Link>{" "}
          to design pages.
        </p>
      ) : (
        (first || fresh) && !working && <p className="mt-2 text-xs text-muted">Takes a few minutes.</p>
      )}
    </section>
  );
}

/** Their own photos, for you to say which may go on the new site. Costs nothing. */
const LONGEST = 3000;

/**
 * A photo as it should be stored, in base64. Phone photos are far larger than a page needs and are often HEIC, which
 * only Safari can open, so anything large or in another format is redrawn as a JPEG the browser made itself.
 */
async function ready(file: File): Promise<string> {
  const plain = /^image\/(jpeg|png|webp)$/.test(file.type);
  const url = URL.createObjectURL(file);
  let blob: Blob = file;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight));
    if (!plain || scale < 1 || file.size > 4_000_000) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const drawn = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
      if (drawn) blob = drawn;
    }
  } catch {
    if (!plain) throw new Error(`${file.name} cannot be opened in this browser. iPhone photos (HEIC) open in Safari.`);
  } finally {
    URL.revokeObjectURL(url);
  }
  if (blob.size > 8_000_000) throw new Error(`${file.name} is too large. Keep each photo under 8 MB.`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** Reads pictures from your computer and adds them to the prototype as the client's own photos. */
function AddPhotos({ id }: { id: string }) {
  const input = useRef<HTMLInputElement>(null);
  const add = useAct(
    async (list: File[]) => {
      const files = await Promise.all(list.map(async (file) => ({ name: file.name, data: await ready(file) })));
      return addPhotos({ data: { id, files } });
    },
    {
      done: (count) =>
        `${count} ${count === 1 ? "photo" : "photos"} added. The next design can use ${count === 1 ? "it" : "them"}.`,
    },
  );
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        hidden
        onChange={(e) => {
          const list = [...(e.target.files ?? [])].slice(0, 12);
          e.target.value = "";
          if (list.length) add.mutate(list);
        }}
      />
      <Button icon={<ImagePlus />} busy={add.isPending} onClick={() => input.current?.click()}>
        Add photos
      </Button>
    </>
  );
}

function PhotoPicker({
  p,
  run,
  onClose,
}: {
  p: Loaded;
  run: (request: string, fresh: boolean) => Promise<boolean>;
  onClose: () => void;
}) {
  const photos = p.pictures.filter((one) => one.kind !== "logo");
  const samples = photos.filter((one) => one.kind === "stock").length;
  const [off, setOff] = useState(() => new Set(photos.filter((one) => one.off).map((one) => one.n)));
  const used = photos.length - off.size;
  const save = useAct(() => choosePhotos({ data: { id: p.id, off: [...off] } }), {
    after: (held) => {
      onClose();
      if (held) void run(held.request, held.fresh);
      else toast("Saved. The next design uses only these.");
    },
  });
  return (
    <div className="m-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-surface shadow-card">
      <div className="border-b border-line p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Choose their photos</h2>
          {!p.held && <AddPhotos id={p.id} />}
        </div>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          These are the {photos.length - samples} best photos found on their website
          {samples > 0 && `, and ${samples} sample ${samples === 1 ? "photo" : "photos"} from a photo library`}. Click
          any you would not put on a new site, such as one with a stamp across it, a blurry one or old work.
          {p.held && " Nothing has been paid for yet."}
        </p>
      </div>
      <ul className="grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-y-auto p-5 xl:grid-cols-3 2xl:grid-cols-4">
        {photos.map((one) => {
          const out = off.has(one.n);
          return (
            <li key={one.n} className="relative">
              <button
                type="button"
                aria-pressed={!out}
                aria-label={`${out ? "Use" : "Do not use"} photo ${one.n}${one.alt ? `, ${one.alt}` : ""}`}
                className={cx(
                  "block w-full overflow-hidden rounded-lg bg-sunken outline-offset-2 ring-2",
                  out ? "ring-transparent" : "ring-accent",
                )}
                onClick={() =>
                  setOff((now) => {
                    const next = new Set(now);
                    if (!next.delete(one.n)) next.add(one.n);
                    return next;
                  })
                }
              >
                <img
                  src={`/c/${p.token}/i/${one.n}`}
                  alt=""
                  loading="lazy"
                  className={cx("aspect-4/3 w-full object-contain", out && "opacity-25 grayscale")}
                />
              </button>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                <span className={cx(out ? "font-medium text-red-fg" : "tabular-nums")}>
                  {out ? "Not used" : one.kind === "stock" ? "Sample photo" : `${one.width} × ${one.height}`}
                </span>
                <a href={`/c/${p.token}/i/${one.n}`} target="_blank" rel="noreferrer" className="hover:text-ink">
                  Full size
                </a>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4">
        <p className="text-sm text-ink-2">
          {used} of {photos.length} may be used
          {used < 5 && ". With fewer than five, sample photos fill the gaps."}
        </p>
        <div className="flex gap-2">
          {!p.held && <Button onClick={onClose}>Cancel</Button>}
          <Button look="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
            {p.held ? `Design with ${used === photos.length ? "all of them" : `these ${used}`}` : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}
