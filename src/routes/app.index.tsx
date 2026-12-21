import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Home } from "lucide-react";
import type { ReactNode } from "react";

import { EventIcon } from "~/components/events.tsx";
import { useDone } from "~/components/records.ts";
import { Top } from "~/components/shell.tsx";
import { Avatar, Checkbox, cx, Failed, Loading, Tag } from "~/components/ui.tsx";
import { ago, day, mid, money } from "~/lib/format.ts";
import { CHANGE_SIZE, optionOf, STAGES } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/")({ component: HomePage });

function Panel({ title, to, children, empty }: { title: string; to: string; children: ReactNode[]; empty: string }) {
  return (
    <section className="rounded-xl shadow-card">
      <div className="flex h-10 items-center justify-between border-b border-line px-3.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Link to={to} className="flex items-center gap-1 text-xs font-medium text-muted hover:text-ink">
          View all <ArrowRight className="size-3" />
        </Link>
      </div>
      {children.length ? (
        <ul className="divide-y divide-line">{children}</ul>
      ) : (
        <p className="px-3.5 py-6 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

const row = "flex min-h-10 items-center gap-2.5 px-3.5 py-2 text-sm";

const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One sentence on what is waiting, so the screen says what matters before it shows the numbers. */
function today(h: { queue: number; tasks: unknown[]; unread: unknown[]; changes: unknown[] }): string {
  const waiting = [
    h.queue > 0 && some(h.queue, "lead to contact", "leads to contact"),
    h.tasks.length > 0 && some(h.tasks.length, "task due", "tasks due"),
    h.unread.length > 0 && some(h.unread.length, "unread email", "unread emails"),
    h.changes.length > 0 && some(h.changes.length, "change request waiting", "change requests waiting"),
  ].filter((part): part is string => !!part);
  if (waiting.length === 0) return "Nothing is waiting on you today.";
  const last = waiting.pop()!;
  return `${waiting.length ? `${waiting.join(", ")} and ${last}` : last}.`.replace(/^./, (c) => c.toUpperCase());
}

function HomePage() {
  const home = useQuery(load.home);
  const finish = useDone();
  const h = home.data;
  return (
    <>
      <Top icon={<Home />} title="Home" />
      {home.isError ? (
        <Failed error={home.error} />
      ) : !h ? (
        <Loading />
      ) : (
        <div className="overflow-y-auto p-4 md:p-6">
          <div className="mx-auto max-w-5xl space-y-5 2xl:max-w-[110rem]">
            <p className="font-serif text-2xl leading-snug tracking-tight text-balance">{today(h)}</p>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {(
                [
                  [
                    "Monthly income",
                    money(h.mrr),
                    `${h.clients} paying ${h.clients === 1 ? "client" : "clients"}`,
                    "/app/money",
                  ],
                  ["Open deals", String(h.open.n), `${money(h.open.monthly)} a month if all are won`, "/app/deals"],
                  [
                    "To contact today",
                    String(h.queue),
                    h.queue === 1 ? "company to contact" : "companies to contact",
                    "/app/companies",
                  ],
                  [
                    "Live sites",
                    String(h.live),
                    `${h.changes.length} open ${h.changes.length === 1 ? "change" : "changes"}`,
                    "/app/sites",
                  ],
                ] as const
              ).map(([label, value, note, to]) => (
                <Link key={label} to={to} className="flex flex-col rounded-xl bg-sunken px-4 py-3.5 hover:bg-hover">
                  <dt className="order-2 mt-2 text-sm text-ink-2">{label}</dt>
                  <dd className="order-1 font-serif text-3xl leading-none tracking-tight tabular-nums">{value}</dd>
                  <dd className="order-3 mt-0.5 text-xs text-muted">{note}</dd>
                </Link>
              ))}
            </dl>
            <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-4">
              <Panel title="Going quiet" to="/app/deals" empty="Every open deal has a next step and a date.">
                {h.quiet.map((d) => (
                  <li key={d.id}>
                    <Link
                      to={d.companyId ? "/app/companies/$id" : "/app/deals"}
                      params={{ id: d.companyId ?? "" }}
                      className={cx(row, "hover:bg-sunken")}
                    >
                      <Avatar name={d.companyName ?? d.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{d.companyName ?? d.name}</span>
                        <span className="block truncate text-xs text-muted">
                          {!d.nextStepAt
                            ? "No next step"
                            : d.nextStepAt < Date.now()
                              ? `${d.nextStep || "Next step"} was due ${mid(day(d.nextStepAt))}`
                              : `No activity since ${mid(day(d.updatedAt))}`}
                        </span>
                      </span>
                      <Tag tone={optionOf(STAGES, d.stage).tone}>{optionOf(STAGES, d.stage).label}</Tag>
                    </Link>
                  </li>
                ))}
              </Panel>
              <Panel title="Tasks due" to="/app/tasks" empty="Nothing due today.">
                {h.tasks.map((t) => (
                  <li key={t.id} className={row}>
                    <Checkbox round on={false} label={`Finish ${t.title}`} onChange={() => finish(t.id)} />
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    {t.companyName && <span className="max-w-32 truncate text-xs text-muted">{t.companyName}</span>}
                    <span
                      className={cx(
                        "text-xs",
                        t.dueAt && new Date(t.dueAt).setHours(23, 59) < Date.now()
                          ? "font-medium text-red-fg"
                          : "text-muted",
                      )}
                    >
                      {t.dueAt && day(t.dueAt)}
                    </span>
                  </li>
                ))}
              </Panel>
              <Panel title="Unread email" to="/app/inbox" empty="You're all caught up.">
                {h.unread.map((t) => (
                  <li key={t.id}>
                    <Link to="/app/inbox" search={{ thread: t.id }} className={cx(row, "hover:bg-sunken")}>
                      <Avatar name={t.companyName ?? t.subject} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.subject || "No subject"}</span>
                        <span className="block truncate text-xs text-muted">{t.snippet}</span>
                      </span>
                      <span className="text-xs text-muted">{ago(t.lastAt)}</span>
                    </Link>
                  </li>
                ))}
              </Panel>
              <Panel title="Change requests" to="/app/changes" empty="No changes waiting.">
                {h.changes.map((c) => (
                  <li key={c.id}>
                    <Link
                      to="/app/companies/$id"
                      params={{ id: c.companyId }}
                      search={{ tab: "site" }}
                      className={cx(row, "hover:bg-sunken")}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{c.title}</span>
                        <span className="block truncate text-xs text-muted">
                          {c.companyName}, {mid(ago(c.createdAt))}
                        </span>
                      </span>
                      <Tag tone={optionOf(CHANGE_SIZE, c.size).tone}>{optionOf(CHANGE_SIZE, c.size).label}</Tag>
                    </Link>
                  </li>
                ))}
              </Panel>
            </div>
            <section>
              <h2 className="mb-2 text-sm font-semibold">Recent activity</h2>
              {h.events.length === 0 && (
                <p className="text-sm text-muted">
                  Nothing has happened yet. Start in the lead finder, or add a company you already know.
                </p>
              )}
              <ul>
                {h.events.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-1.5 text-sm">
                    <EventIcon kind={e.kind} />
                    <span className="min-w-0 flex-1 truncate">
                      {e.companyId && (
                        <Link
                          to="/app/companies/$id"
                          params={{ id: e.companyId }}
                          className="font-medium hover:underline"
                        >
                          {e.companyName}
                        </Link>
                      )}{" "}
                      <span className="text-ink-2">{e.title}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted">{ago(e.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
