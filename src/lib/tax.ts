/**
 * A year's figures for the tax return. Stripe says what came in, what went back and what it kept; the ad ledgers
 * say how much of that was clients' advertising money passed on to Google. Studio only adds up what those two hold:
 * it knows nothing of your other costs, and it is a worksheet to check with whoever does the return, not the return.
 *
 * All amounts are cents.
 */
import type { ExpenseKind, PayMethod } from "../db/schema.ts";
import { EXPENSE_KINDS, formState, formThreshold, PAID_FOR_WORK } from "./shoots.ts";

/** One movement on the Stripe balance, as Stripe classes it for accounts. */
export interface BalanceEntry {
  /** Stripe's reporting category: charge, refund, dispute, dispute_reversal, fee, payout and others. */
  readonly category: string;
  /** What moved, before Stripe's fee. Negative when money left. */
  readonly amount: number;
  /** Stripe's fee on this movement. Negative when a fee was handed back. */
  readonly fee: number;
  /** Seconds since 1970. */
  readonly created: number;
}

export interface StripeYear {
  /** Every payment received, before anything is taken off. This is the figure a 1099-K reports. */
  readonly gross: number;
  /** Money given back to clients. */
  readonly refunds: number;
  /** Money a payer's bank took back, less what was won back. */
  readonly disputes: number;
  /** What Stripe kept. */
  readonly fees: number;
  readonly payments: number;
  /** Gross for each month, January first. */
  readonly months: readonly number[];
}

export function stripeYear(entries: readonly BalanceEntry[]): StripeYear {
  let gross = 0;
  let refunds = 0;
  let disputes = 0;
  let fees = 0;
  let payments = 0;
  const months = Array.from({ length: 12 }, () => 0);
  for (const e of entries) {
    fees += e.fee;
    if (e.category === "charge") {
      gross += e.amount;
      payments += 1;
      // Pacific time, where the business is: eight hours behind in winter, which is when a year turns.
      const month = new Date((e.created - 8 * 3600) * 1000).getUTCMonth();
      months[month] = (months[month] ?? 0) + e.amount;
    } else if (e.category === "charge_failure") {
      // A bank debit that bounced. Stripe counted it as a payment first, so it comes back off the gross.
      gross += e.amount;
      payments -= 1;
    } else if (e.category === "refund") refunds -= e.amount;
    else if (e.category === "dispute") disputes -= e.amount;
    else if (e.category === "dispute_reversal") disputes -= e.amount;
    else if (e.category === "fee") fees -= e.amount;
  }
  return { gross, refunds, disputes, fees, payments, months };
}

export interface AdLine {
  readonly kind: "paid" | "spend" | "fee" | "refund" | "adjust";
  readonly cents: number;
  /** 2026-12-24 */
  readonly date: string;
}

export interface AdYear {
  /** Clients' payments for advertising, budget and fee together. Already inside Stripe's gross. */
  readonly received: number;
  /** What Google spent of it. */
  readonly spent: number;
  /** Studio's management fees. */
  readonly fees: number;
  /** Unspent budget returned to clients. Already inside Stripe's refunds when it went back through Stripe. */
  readonly returned: number;
  /** Clients' ad money paid in but not yet spent when the year ended. */
  readonly held: number;
}

export function adYear(lines: readonly AdLine[], year: number): AdYear {
  const inYear = lines.filter((line) => line.date.startsWith(`${year}-`));
  const sum = (kind: AdLine["kind"], from = inYear) =>
    from.filter((line) => line.kind === kind).reduce((all, line) => all + line.cents, 0);
  const upTo = lines.filter((line) => line.date <= `${year}-12-31`);
  return {
    received: sum("paid"),
    spent: sum("spend"),
    fees: sum("fee"),
    returned: sum("refund"),
    held: sum("paid", upTo) + sum("adjust", upTo) - sum("spend", upTo) - sum("fee", upTo) - sum("refund", upTo),
  };
}

/** One payment out, as the worksheet needs it. */
export interface CostLine {
  readonly cents: number;
  readonly kind: ExpenseKind;
  readonly payee: string;
  readonly method: PayMethod;
  readonly photographerId: string | null;
  /** The day their W-9 arrived, when the payee is a photographer on record. */
  readonly w9On: string | null;
}

/** Someone paid for their work during the year, and where they stand against the 1099-NEC threshold. */
export interface Payee {
  readonly name: string;
  readonly photographerId: string | null;
  readonly cents: number;
  /** What was paid through Venmo or PayPal, which those services may report themselves. Inside `cents`. */
  readonly byApp: number;
  readonly hasW9: boolean;
  readonly form: "due" | "near" | "clear";
}

export interface Costs {
  readonly total: number;
  /** Each kind of cost with anything in it, in the order the kinds are listed. */
  readonly kinds: readonly {
    readonly kind: ExpenseKind;
    readonly label: string;
    readonly where: string;
    readonly cents: number;
  }[];
  /** Largest first. */
  readonly payees: readonly Payee[];
  readonly threshold: number;
}

/** A year's recorded costs, and everyone paid for their work in it. A photographer is one payee however their name was typed. */
export function costYear(lines: readonly CostLine[], year: number): Costs {
  const byKind = new Map<ExpenseKind, number>();
  const people = new Map<
    string,
    { name: string; photographerId: string | null; cents: number; byApp: number; hasW9: boolean }
  >();
  for (const line of lines) {
    byKind.set(line.kind, (byKind.get(line.kind) ?? 0) + line.cents);
    if (!PAID_FOR_WORK.has(line.kind)) continue;
    const key = line.photographerId ?? `name:${line.payee.trim().toLowerCase()}`;
    const one = people.get(key) ?? {
      name: line.payee,
      photographerId: line.photographerId,
      cents: 0,
      byApp: 0,
      hasW9: false,
    };
    one.cents += line.cents;
    if (line.method === "venmo" || line.method === "paypal") one.byApp += line.cents;
    one.hasW9 ||= !!line.w9On;
    people.set(key, one);
  }
  return {
    total: lines.reduce((all, line) => all + line.cents, 0),
    kinds: EXPENSE_KINDS.filter((one) => byKind.has(one.value)).map((one) => ({
      kind: one.value,
      label: one.label,
      where: one.where,
      cents: byKind.get(one.value)!,
    })),
    payees: [...people.values()]
      .map((one) => ({ ...one, form: formState(one.cents, year) }))
      .toSorted((a, b) => b.cents - a.cents),
    threshold: formThreshold(year),
  };
}

export interface TaxLine {
  readonly label: string;
  /** Where this figure usually goes on Schedule C, or empty when it is for reference. */
  readonly where: string;
  readonly cents: number;
  readonly note: string;
}

/** The figures in the order a Schedule C asks for them. */
export function worksheet(stripe: StripeYear, ads: AdYear, costs: Costs): TaxLine[] {
  const back = stripe.refunds + stripe.disputes;
  const before = stripe.gross - back - ads.spent - stripe.fees;
  return [
    {
      label: "Gross receipts",
      where: "Schedule C, line 1",
      cents: stripe.gross,
      note: "Every payment received through Stripe, clients' ad budgets included. A 1099-K from Stripe reports this same figure, before refunds and fees.",
    },
    {
      label: "Returns and allowances",
      where: "Schedule C, line 2",
      cents: back,
      note: "Refunds you gave, and payments a client's bank took back.",
    },
    {
      label: "Advertising bought for clients",
      where: "Schedule C, Part V (other expenses)",
      cents: ads.spent,
      note: "What Google charged for clients' ads. It came in as receipts above and goes out here, so it is not taxed as your income.",
    },
    {
      label: "Stripe fees",
      where: "Schedule C, line 10 or Part V",
      cents: stripe.fees,
      note: "What Stripe kept for handling payments.",
    },
    ...costLines(costs),
    {
      label: "Left after these",
      where: "",
      cents: before - costs.total,
      note: "After every cost recorded under Money. Anything you paid and did not record there is not in this figure: mileage, a home office, a card's other charges.",
    },
    {
      label: "Clients' ad money not yet spent on December 31",
      where: "Ask whoever does your return",
      cents: ads.held,
      note: "Paid in this year, to be spent next year. It sits inside gross receipts above. Whether it counts as this year's income or as money held for the client depends on how it is held.",
    },
  ];
}

/** The recorded costs as worksheet lines, one for each kind. */
export function costLines(costs: Costs): TaxLine[] {
  return costs.kinds.map((one) => ({
    label: one.label,
    where: one.where,
    cents: one.cents,
    note:
      one.kind === "photography"
        ? "What you paid photographers for clients' shoots, by any means, cash included. What clients paid you for those shoots is inside gross receipts."
        : "Recorded by hand under Money.",
  }));
}

/** The worksheet as a file a spreadsheet opens. */
export function taxCsv(
  year: number,
  lines: readonly TaxLine[],
  months: readonly number[],
  payees: readonly Payee[] = [],
): string {
  const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const amount = (cents: number) => (cents / 100).toFixed(2);
  const name = (month: number) =>
    new Date(Date.UTC(year, month, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return [
    ["Figure", "Where it goes", "Amount", "Note"].map(cell).join(","),
    ...lines.map((line) => [cell(line.label), cell(line.where), amount(line.cents), cell(line.note)].join(",")),
    "",
    [cell("Month"), cell(""), cell("Gross receipts"), cell("")].join(","),
    ...months.map((cents, month) => [cell(name(month)), cell(""), amount(cents), cell("")].join(",")),
    ...(payees.length
      ? [
          "",
          [cell("Paid for their work"), cell("W-9 on file"), cell("Amount"), cell("1099-NEC")].join(","),
          ...payees.map((one) =>
            [
              cell(one.name),
              cell(one.hasW9 ? "Yes" : "No"),
              amount(one.cents),
              cell(
                one.form === "due" ? "At or over the threshold" : one.form === "near" ? "Close to the threshold" : "",
              ),
            ].join(","),
          ),
        ]
      : []),
  ].join("\n");
}
