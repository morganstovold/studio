import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { usePreference } from "@ui-sdk/react/preferences";
import {
  Building2,
  CheckSquare,
  ChevronsUpDown,
  CircleDollarSign,
  ClipboardList,
  Compass,
  Globe,
  Home,
  Inbox,
  type LucideIcon,
  Menu as MenuIcon,
  MessageSquareText,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelsTopLeft,
  Plus,
  Search,
  Settings,
  SquareKanban,
  Sun,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { createContext, type ReactNode, use, useDeferredValue, useEffect, useMemo, useState } from "react";

import { load } from "~/lib/queries.ts";
import { remember } from "~/lib/slugs.ts";
import { theme } from "~/lib/theme.ts";
import { checkMail, searchAll } from "~/server/fns.ts";

import { type Creatable, CreateRecord } from "./create.tsx";
import { Mark } from "./mark.tsx";
import { Avatar, Button, cx, Leaving, Menu, MenuItem, Sheet } from "./ui.tsx";

const GROUPS: {
  label?: string;
  items: { to: string; label: string; icon: LucideIcon; count?: "inbox" | "queue" | "changes" | "tasks" | "intake" }[];
}[] = [
  {
    items: [
      { to: "/app", label: "Home", icon: Home },
      { to: "/app/inbox", label: "Inbox", icon: Inbox, count: "inbox" },
      { to: "/app/tasks", label: "Tasks", icon: CheckSquare, count: "tasks" },
    ],
  },
  {
    label: "Find clients",
    items: [
      { to: "/app/intake", label: "Intake", icon: ClipboardList, count: "intake" },
      { to: "/app/leads", label: "Lead finder", icon: Compass },
      { to: "/app/prototypes", label: "Prototypes", icon: PanelsTopLeft },
    ],
  },
  {
    label: "Records",
    items: [
      { to: "/app/companies", label: "Companies", icon: Building2, count: "queue" },
      { to: "/app/people", label: "People", icon: Users },
      { to: "/app/deals", label: "Deals", icon: SquareKanban },
    ],
  },
  {
    label: "Clients",
    items: [
      { to: "/app/sites", label: "Sites", icon: Globe },
      { to: "/app/changes", label: "Change requests", icon: Wrench, count: "changes" },
      { to: "/app/forms", label: "Form messages", icon: MessageSquareText },
      { to: "/app/money", label: "Money", icon: CircleDollarSign },
    ],
  },
];

/** One row of the sidebar. */
/** Where this browser remembers that the sidebar is kept small. */
const SMALL = "studio-sidebar-small";

const NAV = "mb-px flex h-8 items-center gap-2.5 rounded-lg px-2 text-sm font-medium";

const ShellContext = createContext<{ create: (what: Creatable, companyId?: string) => void; openNav: () => void }>({
  create: () => undefined,
  openNav: () => undefined,
});
export const useShell = () => use(ShellContext);

/** Loads the main lists while nothing else is happening, and a company as soon as the pointer reaches its link. */
function useReadyAhead() {
  const queries = useQueryClient();
  useEffect(() => {
    const timer = setTimeout(() => {
      const { home, companies, people, deals, tasks, sites, changes, threads, queue, settings, money, prototypes } =
        load;
      void (async () => {
        for (const one of [
          home,
          companies,
          deals,
          tasks,
          people,
          threads,
          queue,
          sites,
          changes,
          settings,
          money,
          prototypes,
        ])
          await queries.prefetchQuery(one as typeof home);
      })();
    }, 300);
    return () => clearTimeout(timer);
  }, [queries]);
  return (target: EventTarget) => {
    const link =
      target instanceof Element ? target.closest('a[href^="/app/companies/"], a[href^="/companies/"]') : null;
    const id = link && /^(?:\/app)?\/companies\/([\w-]+)/.exec(link.getAttribute("href")!)?.[1];
    if (id) void queries.prefetchQuery(load.company(id));
  };
}

/** Looks for new mail every 15 seconds while the window is in view, and refreshes the screen when there is some. */
function useMailCheck() {
  const queries = useQueryClient();
  const { dataUpdatedAt, data } = useQuery({
    queryKey: ["mail check"],
    queryFn: () => checkMail(),
    refetchInterval: 15_000,
    retry: false,
  });
  const added = data?.added ?? 0;
  useEffect(() => {
    if (added > 0) void queries.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "mail check" });
  }, [added, dataUpdatedAt, queries]);
}

export function Shell({ children }: { children: ReactNode }) {
  const [palette, setPalette] = useState(false);
  const [making, setMaking] = useState<{ what: Creatable; companyId?: string }>();
  const [nav, setNav] = useState(false);
  // On a large screen the sidebar can be kept small. It widens while the pointer or the keyboard is in it.
  const [small, setSmall] = useState(false);
  useEffect(() => setSmall(localStorage.getItem(SMALL) === "1"), []);
  const keepSmall = (next: boolean) => {
    setSmall(next);
    localStorage.setItem(SMALL, next ? "1" : "0");
  };
  const path = useRouterState({ select: (s) => s.location.pathname });
  const counts = useQuery(load.counts);
  // Learnt once, so every link to a company is written with its readable name.
  const names = useQuery(load.companyNames);
  remember(names.data);
  const ahead = useReadyAhead();
  useMailCheck();

  useEffect(() => setNav(false), [path]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((open) => !open);
      }
    };
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  }, []);

  const context = useMemo(
    () => ({
      create: (what: Creatable, companyId?: string) => setMaking({ what, ...(companyId ? { companyId } : {}) }),
      openNav: () => setNav(true),
    }),
    [],
  );

  return (
    <ShellContext value={context}>
      {/* Only a hint that a link may be opened soon, so it needs no keyboard twin. */}
      {/* oxlint-disable-next-line jsx-a11y/mouse-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div className="flex h-dvh overflow-hidden bg-[#0f0e0d]" onPointerOver={(e) => ahead(e.target)}>
        <button
          type="button"
          aria-label="Close menu"
          tabIndex={nav ? 0 : -1}
          className={cx(
            "fixed inset-0 z-30 bg-black/40 transition-opacity duration-200 md:hidden",
            !nav && "pointer-events-none opacity-0",
          )}
          onClick={() => setNav(false)}
        />
        {/* Holds the sidebar's place in the row. The sidebar itself floats over it, so it can widen over the page. */}
        <div
          className={cx("shrink-0 transition-[width] duration-200 ease-out md:relative", small ? "md:w-11" : "md:w-60")}
        >
          <aside
            data-small={small || undefined}
            className={cx(
              "rail group/rail fixed inset-y-0 left-0 z-40 w-60 overflow-hidden bg-side duration-200 ease-out",
              "max-md:transition-[translate,visibility] md:absolute md:transition-[width,box-shadow]",
              !nav && "max-md:invisible max-md:-translate-x-full",
              small &&
                "md:w-11 md:hover:w-60 md:hover:shadow-[1px_0_0_rgb(255_255_255/0.08),16px_0_40px_rgb(0_0_0/0.45)] md:hover:delay-75 md:has-focus-visible:w-60",
            )}
          >
            <div
              className={cx(
                "flex h-full w-60 flex-col transition-[translate] duration-200 ease-out",
                // Small, the icons sit in the middle of what is left; the labels are cut off cleanly.
                small &&
                  "md:-translate-x-1.5 md:group-hover/rail:translate-x-0 md:group-hover/rail:delay-75 md:group-has-focus-visible/rail:translate-x-0",
              )}
            >
              <div className="flex h-14 shrink-0 items-center gap-2.5 pr-2 pl-4">
                <Mark />
                <span className="flex-1 truncate font-serif text-xl tracking-tight">Studio</span>
                <Button
                  look="ghost"
                  aria-label="Close menu"
                  icon={<X />}
                  className="md:hidden"
                  onClick={() => setNav(false)}
                />
                <Button
                  look="ghost"
                  aria-label={small ? "Keep the sidebar open" : "Make the sidebar small"}
                  title={small ? "Keep the sidebar open" : "Make the sidebar small"}
                  icon={small ? <PanelLeftOpen /> : <PanelLeftClose />}
                  className="text-muted max-md:hidden"
                  onClick={() => keepSmall(!small)}
                />
              </div>
              <div className="flex shrink-0 gap-1.5 px-3 pb-4">
                <button
                  type="button"
                  onClick={() => setPalette(true)}
                  className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line-2 bg-raised px-2 text-sm text-muted shadow-btn hover:bg-hover"
                >
                  <Search className="size-4" />
                  Search
                  <kbd className="ml-auto rounded border border-line-2 px-1 font-sans text-[0.6875rem] leading-4">
                    ⌘K
                  </kbd>
                </button>
                <Button aria-label="New company" icon={<Plus />} onClick={() => setMaking({ what: "companies" })} />
              </div>
              <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label="Main">
                {GROUPS.map((group) => (
                  <div key={group.label ?? "top"} className="mb-5">
                    {group.label && (
                      <p className="px-2 pb-1.5 text-[0.6875rem] font-medium tracking-[0.08em] text-muted uppercase transition-opacity duration-200 md:group-[[data-small]:not(:hover):not(:has(:focus-visible))]/rail:opacity-0">
                        {group.label}
                      </p>
                    )}
                    {group.items.map(({ to, label, icon: Icon, count }) => {
                      const here =
                        to === "/app" ? path === "/app" || path === "/app/" : path === to || path.startsWith(`${to}/`);
                      const n = count ? (counts.data?.[count] ?? 0) : 0;
                      return (
                        <Link
                          key={to}
                          to={to}
                          // Home is only "here" on Home itself, not on every screen under it.
                          activeOptions={{ exact: to === "/app" }}
                          aria-current={here ? "page" : undefined}
                          className={cx(NAV, here ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover hover:text-ink")}
                        >
                          <Icon className={cx("size-4", here ? "text-brass" : "text-muted")} />
                          <span className="flex-1 truncate">{label}</span>
                          {n > 0 && (
                            <span className="text-xs font-medium text-muted tabular-nums">{n > 99 ? "99+" : n}</span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </nav>
              <Account studio={counts.data?.studio ?? "Your studio"} path={path} />
            </div>
          </aside>
        </div>
        <main className="canvas flex min-w-0 flex-1 flex-col overflow-hidden bg-surface md:my-2 md:mr-2 md:rounded-xl md:shadow-[0_0_0_1px_rgb(255_255_255/0.07)]">
          {/* A page waits a moment for the names, so none of its links is written without them. */}
          {names.isPending ? null : children}
        </main>
      </div>
      <Palette open={palette} onClose={() => setPalette(false)} />
      <Leaving>
        {making && (
          <CreateRecord what={making.what} companyId={making.companyId} onClose={() => setMaking(undefined)} />
        )}
      </Leaving>
    </ShellContext>
  );
}

const LOOKS = [
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
  ["system", "Same as this device", Monitor],
] as const;

function Account({ studio, path }: { studio: string; path: string }) {
  const { value } = usePreference(theme);
  const here = path.startsWith("/app/settings");
  return (
    <div className="shrink-0 space-y-1.5 border-t border-line px-3 pt-3 pb-3.5">
      <Link
        to="/app/settings"
        aria-current={here ? "page" : undefined}
        className={cx(NAV, here ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover hover:text-ink")}
      >
        <Settings className={cx("size-4", here ? "text-brass" : "text-muted")} />
        Settings
      </Link>
      <Menu
        align="start"
        trigger={
          <button
            type="button"
            className="flex h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm font-medium hover:bg-hover"
          >
            <Avatar name={studio} />
            <span className="flex-1 truncate">{studio}</span>
            <ChevronsUpDown className="size-3.5 text-muted" />
          </button>
        }
      >
        {LOOKS.map(([key, label, Icon]) => (
          <MenuItem key={key} icon={<Icon />} checked={value === key} onSelect={() => theme.set(key)}>
            {label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}

/** The bar at the top of every screen. Its buttons sit the same 8px from the top, right and bottom edge. */
export function Top({
  icon,
  title,
  children,
  trail,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  trail?: ReactNode;
}) {
  const { openNav } = useShell();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line pr-3 pl-5 max-md:pl-2">
      <Button look="ghost" aria-label="Open menu" icon={<MenuIcon />} className="md:hidden" onClick={openNav} />
      {/* The serif title sits high in its line, so the icon is lifted to meet the middle of the letters. */}
      {icon && <span className="relative -top-0.5 text-muted max-md:hidden [&_svg]:size-4">{icon}</span>}
      {trail}
      <h1 className="min-w-0 truncate font-serif text-xl tracking-tight">{title}</h1>
      <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
    </header>
  );
}

const CREATE: [Creatable, string][] = [
  ["companies", "New company"],
  ["people", "New person"],
  ["deals", "New deal"],
  ["tasks", "New task"],
  ["sites", "New site"],
  ["changeRequests", "New change request"],
];

function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState("");
  const [making, setMaking] = useState<Creatable>();
  const q = useDeferredValue(text.trim());
  const navigate = useNavigate();
  const hits = useQuery({
    queryKey: ["search", q],
    queryFn: () => searchAll({ data: { q } }),
    enabled: open,
    placeholderData: (previous) => previous,
  });
  useEffect(() => {
    if (!open) return;
    setText("");
    setMaking(undefined);
  }, [open]);

  const go = (action: () => void) => () => {
    onClose();
    action();
  };
  const company = (id: string | null) =>
    go(() => void (id ? navigate({ to: "/app/companies/$id", params: { id } }) : navigate({ to: "/app/people" })));
  const matches = (label: string) => label.toLowerCase().includes(q.toLowerCase());
  const places = [...GROUPS.flatMap((g) => g.items), { to: "/app/settings", label: "Settings", icon: Settings }].filter(
    (p) => matches(p.label),
  );
  const creating = CREATE.filter(([, label]) => matches(label));
  const item =
    "flex h-9 items-center gap-2.5 rounded-lg px-2 text-sm data-[highlighted]:bg-hover [&_svg]:size-4 [&_svg]:text-muted";
  const group = (label: string, children: ReactNode[]) =>
    children.length > 0 && (
      <CommandGroup className="pb-1">
        <CommandGroupLabel className="px-2 pt-2 pb-1 text-xs font-medium text-muted">{label}</CommandGroupLabel>
        {children}
      </CommandGroup>
    );
  return (
    <Sheet open={open} onClose={onClose} title="Search and commands">
      <Command filter={false} loop autoHighlight query={text} onQueryChange={(next) => setText(next)}>
        <div className="flex items-center gap-2.5 border-b border-line pr-3 pl-4">
          <Search className="size-4 shrink-0 text-muted" />
          <CommandInput
            aria-label="Search records or jump to a page"
            placeholder="Search records or jump to a page"
            className="h-12 min-w-0 flex-1 border-0 bg-transparent p-0 outline-none"
          />
          <kbd className="rounded border border-line-2 px-1.5 font-sans text-[0.6875rem] leading-4.5 text-muted">
            Esc
          </kbd>
        </div>
        <CommandEmpty className="text-center text-sm text-muted data-[empty]:py-10">Nothing found.</CommandEmpty>
        <CommandList className="max-h-[min(26rem,58vh)] overflow-y-auto p-2">
          {group(
            q ? "Companies" : "Recent companies",
            (hits.data?.companies ?? []).map((c) => (
              <CommandItem key={c.id} value={`company-${c.id}`} onSelect={company(c.id)} className={item}>
                <Avatar name={c.name} />
                <span className="truncate">{c.name}</span>
                <span className="ml-auto text-xs text-muted">{c.sub}</span>
              </CommandItem>
            )),
          )}
          {group(
            "People",
            (q ? (hits.data?.people ?? []) : []).map((p) => (
              <CommandItem key={p.id} value={`person-${p.id}`} onSelect={company(p.companyId)} className={item}>
                <Avatar name={p.name} round />
                <span className="truncate">{p.name}</span>
                <span className="ml-auto truncate text-xs text-muted">{p.sub}</span>
              </CommandItem>
            )),
          )}
          {group(
            "Deals",
            (q ? (hits.data?.deals ?? []) : []).map((d) => (
              <CommandItem
                key={d.id}
                value={`deal-${d.id}`}
                onSelect={d.companyId ? company(d.companyId) : go(() => void navigate({ to: "/app/deals" }))}
                className={item}
              >
                <SquareKanban />
                <span className="truncate">{d.name}</span>
              </CommandItem>
            )),
          )}
          {group(
            "Create",
            creating.map(([what, label]) => (
              <CommandItem key={what} value={`create-${what}`} onSelect={() => setMaking(what)} className={item}>
                <Plus />
                {label}
              </CommandItem>
            )),
          )}
          {group(
            "Go to",
            places.map(({ to, label, icon: Icon }) => (
              <CommandItem key={to} value={`go-${to}`} onSelect={go(() => void navigate({ to }))} className={item}>
                <Icon />
                {label}
              </CommandItem>
            )),
          )}
        </CommandList>
      </Command>
      {/* Opened from in here, so it stacks on top of the search and Back returns to it. */}
      <Leaving>
        {making && <CreateRecord what={making} onClose={() => setMaking(undefined)} onDone={onClose} />}
      </Leaving>
    </Sheet>
  );
}
