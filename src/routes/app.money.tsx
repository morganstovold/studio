import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CircleDollarSign } from "lucide-react";
import type { ReactNode } from "react";

import { BillTag, quoteTotal } from "~/components/billing.tsx";
import { Expenses } from "~/components/expenses.tsx";
import { Top } from "~/components/shell.tsx";
import { Tax } from "~/components/tax.tsx";
import { Avatar, Failed, Loading, Tag } from "~/components/ui.tsx";
import { DAY, day, money } from "~/lib/format.ts";
import { eachMonth, termsOf } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/money")({ component: MoneyPage });

const who = (id: string | null, name: string | null) => (
  <span className="flex min-w-0 flex-1 items-center gap-2">
    <Avatar name={name ?? "?"} />
    {id ? (
      <Link
        to="/app/companies/$id"
        params={{ id }}
        search={{ tab: "billing" }}
        className="truncate font-medium hover:underline"
      >
        {name}
      </Link>
    ) : (
      <span className="truncate">{name ?? "Deleted company"}</span>
    )}
  </span>
);

function MoneyPage() {
  const q = useQuery(load.money);
  const m = q.data;
  const active = (m?.subscriptions ?? []).filter((s) => s.status === "active" || s.status === "trialing");
  // A client in free introductory months pays nothing yet, and may never.
  const free = (s: { introEndsAt: number | null; firstChargeAt: number | null }) =>
    !!s.introEndsAt || (!!s.firstChargeAt && s.firstChargeAt > Date.now());
  const monthly = active.reduce((sum, s) => sum + (s.pays && !free(s) ? eachMonth(s.pays) : 0), 0);
  const paid = (m?.invoices ?? [])
    .filter((i) => i.status === "paid" && i.createdAt > Date.now() - 30 * DAY)
    .reduce((sum, i) => sum + i.cents, 0);
  const owed = (m?.invoices ?? []).filter((i) => i.status === "open").reduce((sum, i) => sum + i.cents, 0);
  return (
    <>
      <Top icon={<CircleDollarSign />} title="Money" />
      {q.isError ? (
        <Failed error={q.error} />
      ) : !m ? (
        <Loading />
      ) : (
        <div className="overflow-y-auto p-4 md:p-6">
          <div className="mx-auto max-w-4xl space-y-6">
            {!m.stripe && (
              <p className="rounded-xl bg-amber-bg px-4 py-3 text-sm text-amber-fg">
                Stripe is not connected yet, so clients cannot pay.{" "}
                <Link to="/app/settings" search={{ tab: "connections" }} className="font-medium underline">
                  Connect Stripe
                </Link>
              </p>
            )}
            <dl className="grid grid-cols-3 divide-x divide-line rounded-xl shadow-card">
              {(
                [
                  ["Monthly income", monthly],
                  ["Paid in the last 30 days", paid],
                  ["Waiting to be paid", owed],
                ] as const
              ).map(([label, cents]) => (
                <div key={label} className="px-4 py-3.5">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums max-sm:text-lg">
                    {money(cents)}
                  </dd>
                </div>
              ))}
            </dl>
            <List title="Plans" empty="No paying clients yet.">
              {m.subscriptions.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  {who(s.id, s.name)}
                  <span className="tabular-nums max-sm:hidden">{s.pays ? termsOf(s.pays) : "Plan unknown"}</span>
                  {s.firstChargeAt && s.firstChargeAt > Date.now() ? (
                    <Tag tone="green">First charge {day(s.firstChargeAt)}</Tag>
                  ) : s.introEndsAt ? (
                    <Tag tone="blue">Free until {day(s.introEndsAt)}</Tag>
                  ) : (
                    <BillTag status={s.status ?? "incomplete"} />
                  )}
                </li>
              ))}
            </List>
            <List title="Quotes" empty="No quotes yet. Make one from a company's Billing tab.">
              {m.quotes.map((x) => (
                <li key={x.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  {who(x.companyId, x.companyName)}
                  <span className="min-w-0 flex-1 truncate text-ink-2 max-sm:hidden">{x.title}</span>
                  <span className="tabular-nums">{money(quoteTotal(x.items))}</span>
                  <BillTag status={x.status} />
                </li>
              ))}
            </List>
            <List title="Invoices" empty="No invoices yet.">
              {m.invoices.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  {who(i.companyId, i.companyName)}
                  <span className="text-muted max-sm:hidden">
                    {i.url ? (
                      <a href={i.url} target="_blank" rel="noreferrer" className="hover:underline">
                        {i.number ?? "Invoice"}
                      </a>
                    ) : (
                      i.number
                    )}
                  </span>
                  <span className="text-muted max-sm:hidden">{day(i.createdAt)}</span>
                  <span className="tabular-nums">
                    {i.fullCents !== null && i.fullCents > i.cents && (
                      <s className="mr-2 text-muted">{money(i.fullCents)}</s>
                    )}
                    {money(i.cents)}
                  </span>
                  <BillTag status={i.status} />
                </li>
              ))}
            </List>
            <Expenses />
            <Tax />
          </div>
        </div>
      )}
    </>
  );
}

const List = ({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) => (
  <section>
    <h2 className="mb-2 font-semibold">{title}</h2>
    {children.length ? (
      <ul className="divide-y divide-line rounded-xl shadow-card">{children}</ul>
    ) : (
      <p className="text-sm text-muted">{empty}</p>
    )}
  </section>
);
