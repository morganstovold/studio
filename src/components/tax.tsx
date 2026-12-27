import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";

import { money } from "~/lib/format.ts";
import { taxCsv, type TaxLine } from "~/lib/tax.ts";
import { getTax } from "~/server/fns.ts";

import { Button, Failed, Segmented, Skeleton } from "./ui.tsx";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A year's figures for the tax return, in the order a Schedule C asks for them. Read from Stripe when opened, so it
 * is what Stripe itself would report, with clients' advertising money shown going out again.
 */
export function Tax() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["tax", year],
    queryFn: () => getTax({ data: { year } }),
    enabled: open,
    staleTime: 5 * 60_000,
  });
  const t = q.data;
  const save = () => {
    if (!t) return;
    const months = t.connected ? t.stripe.months : [];
    const file = new Blob([taxCsv(t.year, t.lines, months, t.costs.payees)], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `tax-figures-${t.year}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Tax</h2>
        {open && (
          <div className="flex items-center gap-2">
            <Segmented
              label="Tax year"
              value={String(year)}
              onPick={(value) => setYear(Number(value))}
              options={[now - 2, now - 1, now].map((one) => ({ value: String(one), label: String(one) }))}
            />
            <Button icon={<Download />} disabled={!t || (!t.connected && t.lines.length === 0)} onClick={save}>
              Download
            </Button>
          </div>
        )}
      </div>
      {!open ? (
        <div className="rounded-xl px-4 py-3.5 text-sm shadow-card">
          <p className="max-w-prose leading-relaxed text-ink-2">
            The year's figures for your tax return, added up from Stripe: what came in, what went back, what Stripe
            kept, how much was clients' advertising money passed on to Google, and the costs you recorded above.
          </p>
          <Button className="mt-3" onClick={() => setOpen(true)}>
            Show this year's figures
          </Button>
        </div>
      ) : q.isError ? (
        <Failed error={q.error} />
      ) : !t ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : !t.connected ? (
        <>
          <p className="text-sm text-muted">
            Stripe is not connected, so what came in cannot be added up yet.
            {t.lines.length > 0 && " These are the costs you have recorded."}
          </p>
          {t.lines.length > 0 && <Lines lines={t.lines} />}
        </>
      ) : (
        <>
          {!t.live && (
            <p className="mb-3 rounded-xl bg-amber-bg px-4 py-3 text-sm text-amber-fg">
              Stripe is in test mode here, so these are test payments and not real income.
            </p>
          )}
          <Lines lines={t.lines} />
          <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-2 rounded-xl px-4 py-3 text-sm shadow-card sm:grid-cols-6">
            {t.stripe.months.map((cents, month) => (
              <div key={MONTHS[month]}>
                <dt className="text-xs text-muted">{MONTHS[month]}</dt>
                <dd className="tabular-nums">{money(cents)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 max-w-prose text-xs leading-relaxed text-muted">
            {t.stripe.payments} payments in {t.year}. Of the gross, {money(t.ads.received)} was for advertising:{" "}
            {money(t.ads.spent)} spent at Google, {money(t.ads.fees)} your management fees
            {t.ads.returned > 0 ? `, ${money(t.ads.returned)} returned` : ""}. This is a worksheet from Stripe and the
            ad ledgers and the costs you recorded, not a tax return: it leaves out anything you did not record, and
            where each figure goes is the usual place, to confirm with whoever prepares your return.
          </p>
        </>
      )}
    </section>
  );
}

const Lines = ({ lines }: { lines: readonly TaxLine[] }) => (
  <ul className="mt-2 divide-y divide-line rounded-xl shadow-card">
    {lines.map((line) => (
      <li key={line.label} className="px-4 py-3 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-medium">{line.label}</span>
          <span className="font-medium tabular-nums">{money(line.cents)}</span>
        </div>
        {line.where && <p className="mt-0.5 text-xs font-medium text-ink-2">{line.where}</p>}
        <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted">{line.note}</p>
      </li>
    ))}
  </ul>
);
