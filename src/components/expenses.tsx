import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Paperclip, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { money } from "~/lib/format.ts";
import { EXPENSE_KINDS, PAY_METHODS } from "~/lib/shoots.ts";
import { listExpenses, removeExpense } from "~/server/shoots.ts";

import { dayWords, PayModal, sendReceipt } from "./shoots.tsx";
import { Button, ButtonLink, Confirm, Failed, Leaving, Segmented, Skeleton, Tag, useAct } from "./ui.tsx";

/**
 * What the business paid out, a year at a time: photographers, software, anything Stripe never sees. Every line
 * says how it was paid and whether its receipt is attached, because a cost with no record cannot be deducted.
 */
export function Expenses() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["expenses", year], queryFn: () => listExpenses({ data: { year } }) });
  const remove = useAct((id: string) => removeExpense({ data: { id } }), { done: "Removed" });
  const [removing, setRemoving] = useState<{ id: string; words: string } | null>(null);
  const attach = useAct((input: { id: string; file: File }) => sendReceipt(input.id, input.file), {
    done: "Receipt attached",
  });
  const lines = q.data?.lines ?? [];
  const bare = lines.filter((line) => !line.receiptName && !line.reference).length;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Costs</h2>
        <div className="flex items-center gap-2">
          <Segmented
            label="Year"
            value={String(year)}
            onPick={(value) => setYear(Number(value))}
            options={[now - 1, now, now + 1].map((one) => ({ value: String(one), label: String(one) }))}
          />
          <Button icon={<Plus />} onClick={() => setAdding(true)}>
            Record a cost
          </Button>
        </div>
      </div>
      {q.isError ? (
        <Failed error={q.error} />
      ) : !q.data ? (
        <Skeleton className="h-24 w-full rounded-xl" />
      ) : lines.length === 0 ? (
        <p className="rounded-xl px-4 py-3.5 text-sm leading-relaxed text-muted shadow-card">
          Nothing recorded for {year}. Write down what the business pays out, however it is paid: a photographer in
          cash, a subscription on a card. It all goes on the tax worksheet below.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-line rounded-xl shadow-card">
            {lines.map((line) => (
              <li key={line.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {line.payee}
                    {line.shootId && line.shootTitle && (
                      <Link
                        to="/app/shoots/$id"
                        params={{ id: line.shootId }}
                        className="ml-2 font-normal text-muted hover:underline"
                      >
                        {line.shootTitle}
                      </Link>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {dayWords(line.date)} · {EXPENSE_KINDS.find((k) => k.value === line.kind)?.label} ·{" "}
                    {PAY_METHODS.find((m) => m.value === line.method)?.label}
                    {line.reference ? ` · ${line.reference}` : ""}
                    {line.note ? ` · ${line.note}` : ""}
                  </span>
                </span>
                {line.receiptName ? (
                  <ButtonLink href={`/api/expenses/${line.id}/receipt`} newTab icon={<Paperclip />}>
                    Receipt
                  </ButtonLink>
                ) : (
                  <label className="cursor-pointer rounded-md px-1.5 py-1 text-xs text-amber-fg hover:bg-hover">
                    Add receipt
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) attach.mutate({ id: line.id, file });
                      }}
                    />
                  </label>
                )}
                <span className="w-20 text-right font-medium tabular-nums">{money(line.cents)}</span>
                <Button
                  look="ghost"
                  aria-label="Remove this cost"
                  icon={<Trash2 />}
                  onClick={() =>
                    setRemoving({
                      id: line.id,
                      words: `${money(line.cents)} to ${line.payee} on ${dayWords(line.date)}`,
                    })
                  }
                />
              </li>
            ))}
            <li className="flex items-center justify-between px-4 py-2.5 text-sm font-medium">
              <span>
                {year} so far
                {bare > 0 && (
                  <span className="ml-2 font-normal">
                    <Tag tone="amber">{bare} with no receipt or reference</Tag>
                  </span>
                )}
              </span>
              <span className="tabular-nums">{money(q.data.costs.total)}</span>
            </li>
          </ul>
          {q.data.costs.payees.length > 0 && (
            <div className="mt-3 rounded-xl px-4 py-3 text-sm shadow-card">
              <p className="font-medium">Paid for their work in {year}</p>
              <ul className="mt-2 space-y-1.5">
                {q.data.costs.payees.map((one) => (
                  <li key={one.photographerId ?? one.name} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{one.name}</span>
                    {one.form !== "clear" && (
                      <Tag tone={one.form === "due" ? "red" : "amber"}>
                        {one.form === "due" ? "1099-NEC due" : "Close to a 1099-NEC"}
                      </Tag>
                    )}
                    {one.form !== "clear" && !one.hasW9 && <Tag tone="red">No W-9</Tag>}
                    <span className="tabular-nums">{money(one.cents)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 max-w-prose text-xs leading-relaxed text-muted">
                A 1099-NEC is due in January for anyone paid {money(q.data.costs.threshold)} or more for their work in
                the year, by any means, cash included. Payments through Venmo or PayPal may be reported by those
                services instead; whoever prepares your return will say. California can ask for its own form at a lower
                amount.
              </p>
            </div>
          )}
        </>
      )}
      <Leaving>{adding && <PayModal start={{}} onClose={() => setAdding(false)} />}</Leaving>
      <Confirm
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this cost?"
        text={`The record of ${removing?.words ?? "this cost"} and its receipt are deleted, and it leaves the year's costs and the tax worksheet. Remove it only if it was never paid or was entered twice.`}
        action="Remove"
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </section>
  );
}
