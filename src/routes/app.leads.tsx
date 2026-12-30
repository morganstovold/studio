import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Compass, Pause, Play, Plus, Search, X } from "lucide-react";
import { type ReactElement, useDeferredValue, useEffect, useRef, useState } from "react";

import { LeadFacts, Score } from "~/components/lead.tsx";
import { Top } from "~/components/shell.tsx";
import { FilterButton, None, SearchBox, SelectionBar, Toolbar } from "~/components/table.tsx";
import {
  Avatar,
  Bar,
  Button,
  Checkbox,
  cx,
  Empty,
  Failed,
  Field,
  Hint,
  Input,
  Leaving,
  Loading,
  Menu,
  MenuItem,
  Modal,
  Pager,
  Pick,
  Popover,
  problemText,
  Segmented,
  SidePanel,
  Tag,
  Textarea,
  TextButton,
  toast,
  useAct,
  useScreen,
} from "~/components/ui.tsx";
import { compactDollars, hostOf } from "~/lib/format.ts";
import { BUSINESS_CATEGORIES } from "~/lib/places.ts";
import { COMPANY_KIND } from "~/lib/plans.ts";
import { CATEGORIES, categoryOf, FIT, SIZE_LABEL, sizeFrom, websiteLook } from "~/lib/score.ts";
import { tradeLabel, TRADES } from "~/lib/trades.ts";
import {
  addProspect,
  auditProspect,
  gradingStatus,
  findBusinesses,
  getLead,
  importCharities,
  type LeadFilters,
  listProspects,
  queueProspects,
  townsNear,
} from "~/server/fns.ts";

export const Route = createFileRoute("/app/leads")({ component: LeadsPage });

const SIZES = [
  { value: "any", label: "Any size" },
  { value: "small", label: "Small" },
  { value: "established", label: "Established" },
  { value: "large", label: "Large" },
] as const;

const NONE: LeadFilters = {
  text: "",
  cities: [],
  categories: [],
  trades: [],
  minRevenue: null,
  maxRevenue: null,
  website: "any",
  fit: "best",
  kind: "any",
  size: "any",
  status: "new",
  page: 0,
};
const KIND = [
  { value: "any", label: "Businesses and charities" },
  { value: "business", label: "Businesses" },
  { value: "charity", label: "Charities" },
] as const;
const WEBSITE = [
  { value: "any", label: "Any website" },
  { value: "dated", label: "Dated website" },
  { value: "none", label: "No website" },
  { value: "unknown", label: "Not graded" },
] as const;
const STATUS = [
  { value: "new", label: "New" },
  { value: "not_now", label: "Set aside" },
  { value: "company", label: "A company" },
] as const;
const REVENUE = [50_000, 100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000];

function LeadsPage() {
  const [f, setF] = useState(NONE);
  const filters = useDeferredValue(f);
  const list = useQuery({
    queryKey: ["leads", filters],
    queryFn: () => listProspects({ data: filters }),
    placeholderData: (previous) => previous,
  });
  // The last list that loaded stays up when a later one fails, so one refused request never takes the search box
  // and the filters away with it.
  const [shown, setShown] = useState(list.data);
  if (list.data && list.data !== shown) setShown(list.data);
  // What is in the search box. The list is asked for once typing pauses: every request reads the whole table, and
  // one for each letter is more than the database takes at once.
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const wait = setTimeout(() => {
      setSelected(new Set());
      setF((now) => (now.text === typed ? now : { ...now, page: 0, text: typed }));
    }, 350);
    return () => clearTimeout(wait);
  }, [typed]);
  const [open, setOpen] = useState<string>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [modal, setModal] = useState<"find" | "add">();
  const [checking, setChecking] = useState<string>();
  const change = (values: Partial<LeadFilters>) => {
    setSelected(new Set());
    setF((now) => ({ ...now, page: 0, ...values }));
  };
  const queue = useAct((ids: string[]) => queueProspects({ data: { ids } }), {
    done: "Added to outreach",
    after: () => setSelected(new Set()),
  });
  const d = list.data ?? shown;
  const grading = useGrading(!!open || selected.size > 0);
  // Loaded on its own: a check can change the score and move the lead to another page while its panel is open.
  const opened = useQuery({
    queryKey: ["lead", open],
    queryFn: () => getLead({ data: { id: open! } }),
    enabled: !!open,
  });
  const lead = open ? (opened.data ?? d?.rows.find((r) => r.id === open)) : undefined;

  // One after another, so a slow website only holds up itself.
  const checkAll = async (ids: string[]) => {
    let failed = 0;
    for (const [at, id] of ids.entries()) {
      setChecking(`Grading ${at + 1} of ${ids.length}`);
      await auditProspect({ data: { id } }).catch(() => failed++);
    }
    setChecking(undefined);
    setSelected(new Set());
    toast(
      failed ? `${ids.length - failed} graded. ${failed} could not be read automatically.` : `${ids.length} graded`,
    );
    void list.refetch();
  };
  const checkable = d?.rows.filter((r) => selected.has(r.id) && r.website).map((r) => r.id) ?? [];
  const toggle = (key: "cities" | "categories" | "trades", value: string) =>
    change({ [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] });
  const hidden = Object.entries(d?.hidden ?? {}).reduce((sum, [fit, n]) => sum + (fit === "good" ? 0 : n), 0);
  const filtered = JSON.stringify({ ...f, page: 0, status: "new" }) !== JSON.stringify(NONE);

  const wide = useScreen("(min-width: 64rem)");
  // The opened lead: beside the list on a wide screen, in a panel that slides over it on a small one.
  const panel = lead && (
    <>
      <div className="flex shrink-0 items-start gap-2.5 border-b border-line p-4">
        <Avatar name={lead.name} size={28} />
        <h2 className="min-w-0 flex-1 pt-1 leading-5 font-semibold">{lead.name}</h2>
        <Button look="ghost" aria-label="Close" icon={<X />} onClick={() => setOpen(undefined)} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <LeadFacts key={lead.id} lead={lead} />
      </div>
    </>
  );
  return (
    <>
      <Top icon={<Compass />} title="Lead finder">
        <Button icon={<Plus />} onClick={() => setModal("add")}>
          <span className="max-sm:sr-only">Add one</span>
        </Button>
        <Button look="primary" icon={<Search />} onClick={() => setModal("find")}>
          <span className="max-sm:sr-only">Find leads</span>
        </Button>
      </Top>
      {list.isError && !d ? (
        <Failed error={list.error} />
      ) : !d ? (
        <Loading />
      ) : !d.any ? (
        <Empty
          icon={<Compass />}
          title="Find your next clients"
          action={
            <Button look="primary" onClick={() => setModal("find")}>
              Find leads
            </Button>
          }
        >
          Studio looks up every independent business in your cities, leaves out chains and the ones too small to be
          clients, and grades their websites. Established builders, trades, law firms and real estate come first.
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="relative flex min-w-0 flex-1 flex-col">
            <Toolbar>
              <SearchBox label="Search names" value={typed} onChange={setTyped} />
              <FilterMenu
                label="City"
                values={f.cities}
                options={d.cities.map((c) => [c, c])}
                onToggle={(v) => toggle("cities", v)}
              />
              {f.kind !== "charity" && (
                <FilterMenu
                  label="Line of work"
                  values={f.trades}
                  options={TRADES.map((one) => [one.key, one.label])}
                  onToggle={(v) => toggle("trades", v)}
                />
              )}
              <FilterMenu
                label="Category"
                values={f.categories}
                options={[
                  ...(f.kind === "charity" ? [] : BUSINESS_CATEGORIES.map((c) => [c, c] as const)),
                  ...(f.kind === "business" ? [] : Object.entries(CATEGORIES)),
                ]}
                onToggle={(v) => toggle("categories", v)}
              />
              {f.kind === "charity" && (
                <Popover
                  className="w-56 p-3"
                  trigger={
                    <FilterButton on={(f.minRevenue ?? f.maxRevenue) !== null}>
                      Revenue{f.minRevenue !== null && ` from ${compactDollars(f.minRevenue)}`}
                      {f.maxRevenue !== null && ` to ${compactDollars(f.maxRevenue)}`}
                    </FilterButton>
                  }
                >
                  <div className="space-y-3">
                    {(["minRevenue", "maxRevenue"] as const).map((key) => (
                      <Field key={key} label={key === "minRevenue" ? "At least" : "At most"}>
                        <Pick
                          plain
                          label={key === "minRevenue" ? "At least" : "At most"}
                          value={String(f[key] ?? "")}
                          options={[
                            { value: "", label: "Any amount" },
                            ...[...new Set([...REVENUE, ...(f[key] ? [f[key]] : [])])]
                              .toSorted((a, b) => a - b)
                              .map((n) => ({ value: String(n), label: compactDollars(n) })),
                          ]}
                          onPick={(value) => change({ [key]: value ? Number(value) : null })}
                        />
                      </Field>
                    ))}
                  </div>
                </Popover>
              )}
              <OneOf label="Fit" value={f.fit} none="best" options={FIT} onPick={(fit) => change({ fit })} />
              <OneOf
                label="Type"
                value={f.kind}
                none="any"
                options={KIND}
                onPick={(kind) => change({ kind, categories: [], trades: [], minRevenue: null, maxRevenue: null })}
              />
              <OneOf label="Size" value={f.size} none="any" options={SIZES} onPick={(size) => change({ size })} />
              <OneOf
                label="Website"
                value={f.website}
                none="any"
                options={WEBSITE}
                onPick={(website) => change({ website })}
              />
              <OneOf
                label="Status"
                value={f.status}
                none="new"
                options={STATUS}
                onPick={(status) => change({ status })}
              />
              {filtered && (
                <Button
                  look="ghost"
                  className="h-7 px-2!"
                  onClick={() => {
                    setTyped("");
                    change(NONE);
                  }}
                >
                  Clear
                </Button>
              )}
            </Toolbar>
            {list.isError && (
              <p className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-sm text-ink-2">
                The list could not be refreshed, so this is the last one that loaded. {problemText(list.error)}
                <TextButton tone="ink" line onClick={() => void list.refetch()}>
                  Try again
                </TextButton>
              </p>
            )}
            <GradeBar {...grading} />
            {d.rows.length === 0 ? (
              <NoMatch
                onAll={() => change({ ...f, fit: "any" })}
                all={f.fit === "any"}
                grading={!filtered && d.waiting > 0}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="text-left text-muted">
                      {["Organization", "Score", "Website", "Size", "Line of work", "City"].map((label, at) => (
                        <th
                          key={label}
                          className={cx(
                            "sticky top-0 z-10 h-9 border-b border-line bg-surface px-3 text-xs font-medium",
                            at === 0 && "pl-4",
                          )}
                        >
                          <span className="flex items-center gap-2.5">
                            {at === 0 && (
                              <Checkbox
                                label="Select this page"
                                on={d.rows.every((r) => selected.has(r.id))}
                                some={selected.size > 0}
                                onChange={(on) => setSelected(new Set(on ? d.rows.map((r) => r.id) : []))}
                              />
                            )}
                            {label}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((r) => {
                      const look = websiteLook(r);
                      const size = sizeFrom(r);
                      const cell = cx(
                        "h-10 border-b border-line px-3",
                        r.id === open ? "bg-accent-soft" : "bg-surface group-hover:bg-sunken",
                      );
                      return (
                        // The name is a real button, so the row itself only needs the mouse.
                        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
                        <tr key={r.id} className="group" onClick={() => setOpen(r.id)}>
                          <td className={cx(cell, "max-w-80 pl-4")}>
                            <span className="flex items-center gap-2.5">
                              <Checkbox
                                label={`Select ${r.name}`}
                                on={selected.has(r.id)}
                                onChange={(on) =>
                                  setSelected((now) => {
                                    const next = new Set(now);
                                    if (on) next.add(r.id);
                                    else next.delete(r.id);
                                    return next;
                                  })
                                }
                              />
                              <Avatar name={r.name} />
                              <button
                                type="button"
                                className="truncate text-left font-medium"
                                onClick={() => setOpen(r.id)}
                              >
                                {r.name}
                              </button>
                            </span>
                          </td>
                          <td className={cell}>
                            <Score value={r.score} />
                          </td>
                          {/* The cell's words are the grade and the address inside; the check does not look that deep. */}
                          {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label */}
                          <td className={cell}>
                            <Signs signs={r.audit?.dated?.signs}>
                              <span className="flex items-center gap-2">
                                <Tag tone={look.tone}>{look.label}</Tag>
                                {r.website && <span className="max-w-40 truncate text-muted">{hostOf(r.website)}</span>}
                              </span>
                            </Signs>
                          </td>
                          <td className={cell}>
                            {r.revenue ? compactDollars(r.revenue) : size ? SIZE_LABEL[size] : <None />}
                          </td>
                          <td className={cx(cell, "whitespace-nowrap")}>
                            {tradeLabel(r.trade) ?? categoryOf(r) ?? <None />}
                          </td>
                          <td className={cell}>{r.city ?? <None />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex h-10 shrink-0 items-center gap-3 border-t border-line pr-2 pl-4 text-xs text-muted">
              <span>
                {d.total.toLocaleString("en-US")} {d.total === 1 ? "lead" : "leads"}, best first
              </span>
              {f.fit === "best" && f.status === "new" && hidden > 0 && (
                <TextButton className="max-sm:hidden" onClick={() => change({ fit: "any" })}>
                  {hidden.toLocaleString("en-US")} others set aside
                </TextButton>
              )}
              {d.pages > 1 && (
                <span className="ml-auto">
                  <Pager
                    label="Pages of leads"
                    page={f.page + 1}
                    pages={d.pages}
                    onPage={(page) => change({ page: page - 1 })}
                  />
                </span>
              )}
            </div>
            {selected.size > 0 && (
              <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
                {checkable.length > 0 && (
                  <Button busy={!!checking} onClick={() => void checkAll(checkable)}>
                    {checking ?? `Grade ${checkable.length}`}
                  </Button>
                )}
                {f.status !== "company" && (
                  <Button look="primary" busy={queue.isPending} onClick={() => queue.mutate([...selected])}>
                    Add to outreach
                  </Button>
                )}
              </SelectionBar>
            )}
          </div>
          {lead && wide && (
            <aside className="flex w-92 shrink-0 flex-col border-l border-line bg-surface" aria-label={lead.name}>
              {panel}
            </aside>
          )}
          <SidePanel
            open={!!lead && !wide}
            onClose={() => setOpen(undefined)}
            side="right"
            label={lead?.name ?? "Lead"}
            className="w-[min(23rem,100vw)] bg-surface"
          >
            {panel}
          </SidePanel>
        </div>
      )}
      <Leaving>
        {modal === "find" && (
          <FindModal state={d?.state ?? "CA"} cities={d?.cities ?? []} onClose={() => setModal(undefined)} />
        )}
      </Leaving>
      <Leaving>{modal === "add" && <AddModal onClose={() => setModal(undefined)} />}</Leaving>
    </>
  );
}

function FilterMenu({
  label,
  values,
  options,
  onToggle,
}: {
  label: string;
  values: readonly string[];
  options: readonly (readonly [string, string])[];
  onToggle: (value: string) => void;
}) {
  const first = options.find(([v]) => v === values[0])?.[1];
  return (
    <Popover
      className="max-h-80 w-60 overflow-y-auto"
      trigger={
        <FilterButton on={values.length > 0}>
          {values.length === 0 ? label : values.length === 1 ? first : `${label}: ${values.length}`}
        </FilterButton>
      }
    >
      {options.map(([value, name]) => (
        <div key={value} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sm hover:bg-hover">
          <Checkbox label={name} on={values.includes(value)} onChange={() => onToggle(value)} />
          <button type="button" tabIndex={-1} className="h-8 flex-1 truncate text-left" onClick={() => onToggle(value)}>
            {name}
          </button>
        </div>
      ))}
    </Popover>
  );
}

function OneOf<T extends string>({
  label,
  value,
  none,
  options,
  onPick,
}: {
  label: string;
  value: T;
  /** The choice that filters nothing. */
  none: T;
  options: readonly { value: T; label: string }[];
  onPick: (value: T) => void;
}) {
  return (
    <Menu
      align="start"
      trigger={
        <FilterButton on={value !== none}>
          {value === none ? label : options.find((o) => o.value === value)?.label}
        </FilterButton>
      }
    >
      {options.map((o) => (
        <MenuItem key={o.value} checked={o.value === value} onSelect={() => onPick(o.value)}>
          {o.label}
        </MenuItem>
      ))}
    </Menu>
  );
}

/**
 * Grading runs on the server. This only starts or pauses it and watches the count. The list moves as scores
 * come in, so it holds still while someone is reading a lead or selecting rows.
 */
function useGrading(hold: boolean) {
  const queries = useQueryClient();
  const status = useQuery({
    queryKey: ["grading"],
    queryFn: () => gradingStatus(),
    refetchInterval: (q) => (q.state.data?.on ? 4000 : 30_000),
  });
  const { on = false, start = 0, left = 0 } = status.data ?? {};
  const holding = useRef(hold);
  holding.current = hold;
  useEffect(() => {
    if (!holding.current || left === 0) void queries.invalidateQueries({ queryKey: ["leads"] });
  }, [left, queries]);
  const toggle = useAct(async () => {
    const answer = await fetch("/api/grading", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ on: !on }),
    });
    if (!answer.ok) throw new Error(await answer.text());
    await queries.invalidateQueries({ queryKey: ["grading"] });
  });
  return { on, start, left, busy: toggle.isPending, toggle: () => toggle.mutate() };
}

function GradeBar({ on, start, left, busy, toggle }: ReturnType<typeof useGrading>) {
  if (left === 0) return null;
  const done = start - left;
  return (
    <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line bg-sunken pr-2 pl-4 text-sm">
      <span className="truncate">
        {left.toLocaleString("en-US")} {left === 1 ? "website" : "websites"} to grade
        {done > 0 && (
          <span className="text-muted">
            {" "}
            · {done.toLocaleString("en-US")} of {start.toLocaleString("en-US")} done
          </span>
        )}
        {!on && done > 0 && <span className="text-muted"> (paused)</span>}
      </span>
      <Bar task label="Websites graded" value={done} of={start} className="min-w-16 flex-1" />
      <Button look="ghost" className="h-7 px-2!" icon={on ? <Pause /> : <Play />} disabled={busy} onClick={toggle}>
        {on ? "Pause" : done > 0 ? "Continue" : "Grade websites"}
      </Button>
    </div>
  );
}

function NoMatch({ all, grading, onAll }: { all: boolean; grading: boolean; onAll: () => void }) {
  return (
    <div className="flex-1 py-16 text-center text-sm text-muted">
      <p>
        {grading ? "Strong leads show up here as websites are graded." : "No leads match."}
        {all && " Try fewer filters."}
      </p>
      {!all && (
        <Button className="mt-3" onClick={onAll}>
          Include the ones set aside
        </Button>
      )}
    </div>
  );
}

/** Well-off towns, where local businesses tend to have more to spend. */
const WEALTHY = [
  {
    area: "East Bay",
    towns: ["Danville", "San Ramon", "Alamo", "Lafayette", "Orinda", "Moraga", "Pleasanton"],
  },
  { area: "Sacramento foothills", towns: ["El Dorado Hills", "Folsom", "Granite Bay", "Loomis"] },
  { area: "Marin", towns: ["Mill Valley", "Tiburon", "Larkspur", "San Anselmo", "Novato"] },
  { area: "Peninsula and South Bay", towns: ["Los Altos", "Menlo Park", "Los Gatos", "Saratoga", "Burlingame"] },
] as const;

const FIND = [
  { value: "business", label: "Businesses" },
  { value: "charity", label: "Charities" },
] as const;

function FindModal({ state, cities, onClose }: { state: string; cities: readonly string[]; onClose: () => void }) {
  const [kind, setKind] = useState<"business" | "charity">("business");
  const [st, setSt] = useState(state);
  const [text, setText] = useState(cities.join("\n"));
  const [withoutWebsite, setWithoutWebsite] = useState(false);
  const [step, setStep] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [miles, setMiles] = useState("10");
  const names = [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((c) => c.trim())
        .filter(Boolean),
    ),
  ];
  const run = useAct(
    async () => {
      setProblems([]);
      if (kind === "charity") {
        setStep("Reading the IRS list");
        const { found } = await importCharities({ data: { state: st, cities: names } });
        toast(`${found.toLocaleString("en-US")} charities are big enough to be clients`);
        return true;
      }
      let added = 0;
      let left = 0;
      const wrong: string[] = [];
      for (const [at, city] of names.entries()) {
        setStep(`${city}, ${at + 1} of ${names.length}`);
        try {
          const out = await findBusinesses({ data: { state: st, city, withoutWebsite } });
          added += out.added;
          left += out.skipped.chains + out.skipped.noWebsite + out.skipped.notClients;
        } catch (error) {
          wrong.push(`${city}: ${problemText(error)}`);
        }
      }
      setProblems(wrong);
      if (wrong.length < names.length)
        toast(
          `${added.toLocaleString("en-US")} businesses added, ${left.toLocaleString("en-US")} left out as chains, public places or without a website`,
        );
      return wrong.length === 0;
    },
    { after: (clean) => clean && onClose() },
  );
  const widen = useAct(async () => {
    const have = new Set(names.map((c) => c.toUpperCase()));
    const more: string[] = [];
    for (const city of names) {
      const near = await townsNear({ data: { state: st, city, miles: Number(miles) } });
      for (const town of near)
        if (!have.has(town.name.toUpperCase())) {
          have.add(town.name.toUpperCase());
          more.push(town.name);
        }
    }
    setText([...names, ...more].join("\n"));
    toast(
      more.length ? `${more.length} nearby ${more.length === 1 ? "town" : "towns"} added` : "No more towns that near",
    );
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Find leads"
      footer={
        <>
          <Button onClick={onClose}>{run.isPending ? "Close" : "Cancel"}</Button>
          <Button
            look="primary"
            busy={run.isPending}
            disabled={names.length === 0 || st.trim().length !== 2}
            onClick={() => run.mutate(undefined)}
          >
            {run.isPending ? step : `Search ${names.length} ${names.length === 1 ? "city" : "cities"}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Segmented label="What to look for" value={kind} onPick={setKind} options={FIND} />
        <p className="text-sm leading-relaxed text-muted">
          {kind === "business"
            ? "Every independent business with its own website, from the open Overture Maps list. Chains, franchises and public places are left out. Then each website is visited, and each business is scored on its line of work, how established it looks, and how much better its site could be."
            : "Public charities from the IRS list that report at least $250,000 a year. Their websites are not on that list, so search for businesses in the same cities too, which fills many of them in."}
        </p>
        <Field label="State" error={run.problem("state") || widen.problem("state")}>
          <Input value={st} maxLength={2} className="w-20! uppercase" onChange={(e) => setSt(e.target.value)} />
        </Field>
        <Field label="Cities" hint="One on each line. Searching again adds new ones and keeps everything you have.">
          <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {kind === "business" && (
          <div>
            <p className="mb-1.5 text-sm font-medium">Look wider</p>
            <div className="flex items-center gap-2">
              <Pick
                label="How far"
                value={miles}
                options={[5, 10, 15, 25, 40].map((n) => ({ value: String(n), label: `Within ${n} miles` }))}
                onPick={setMiles}
              />
              <Button
                busy={widen.isPending}
                disabled={names.length === 0 || st.trim().length !== 2 || run.isPending}
                onClick={() => widen.mutate(undefined)}
              >
                Add nearby towns
              </Button>
            </div>
            <p className="mt-1.5 text-sm text-muted">
              Adds every town of 5,000 people or more around the cities above, nearest first.
            </p>
          </div>
        )}
        {st.trim().toUpperCase() === "CA" && (
          <div>
            <p className="mb-1.5 text-sm font-medium">Search wealthier towns instead</p>
            <div className="flex flex-wrap gap-1.5">
              {WEALTHY.map(({ area, towns }) => (
                <Button key={area} onClick={() => setText(towns.join("\n"))}>
                  {area}
                </Button>
              ))}
            </div>
          </div>
        )}
        {kind === "business" && (
          <div className="flex items-start gap-2.5 text-sm">
            <span className="mt-0.5 flex">
              <Checkbox label="Include businesses with no website" on={withoutWebsite} onChange={setWithoutWebsite} />
            </span>
            <span>
              Include businesses with no website
              <span className="block text-muted">Many are very small or have decided they do not need one.</span>
            </span>
          </div>
        )}
        {problems.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-lg bg-red-bg p-3 text-sm text-red-fg">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function AddModal({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState({ name: "", city: "", website: "", kind: "business" as "charity" | "business" });
  const set = (key: "name" | "city" | "website") => ({
    value: v[key],
    onChange: (e: { target: { value: string } }) => setV((now) => ({ ...now, [key]: e.target.value })),
  });
  const add = useAct(() => addProspect({ data: v }), { done: "Lead added", after: onClose });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a lead"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" busy={add.isPending} disabled={!v.name.trim()} onClick={() => add.mutate(undefined)}>
            Add
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name" error={add.problem("name")}>
          <Input {...set("name")} />
        </Field>
        <Field label="Type" error={add.problem("kind")}>
          <Pick
            plain
            label="Type"
            value={v.kind}
            options={COMPANY_KIND}
            onPick={(kind) => setV((now) => ({ ...now, kind: kind as "charity" }))}
          />
        </Field>
        <Field label="City" error={add.problem("city")}>
          <Input {...set("city")} />
        </Field>
        <Field label="Website" error={add.problem("website")}>
          <Input {...set("website")} />
        </Field>
      </div>
    </Modal>
  );
}

/** What made a website look dated, shown when the pointer rests on its grade. */
function Signs({ signs, children }: { signs: readonly string[] | undefined; children: ReactElement }) {
  return signs?.length ? (
    <Hint about label={signs.join("\n")}>
      {children}
    </Hint>
  ) : (
    children
  );
}
