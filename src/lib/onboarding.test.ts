import { expect, test } from "bun:test";

import {
  type AdProgress,
  adSteps,
  adTermsText,
  briefProblem,
  cardLimitFor,
  dayIn,
  shiftDay,
  standardAds,
  stepProblem,
} from "./ads.ts";
import { adYear, costYear, stripeYear, taxCsv, worksheet } from "./tax.ts";

const NOTHING: AdProgress = {
  offeredAt: null,
  agreedAt: null,
  briefAt: null,
  subscribed: false,
  fundedAt: null,
  externalId: null,
  cardLast4: null,
  capsAt: null,
  launchedAt: null,
};
const open = (p: AdProgress) =>
  adSteps(p)
    .filter((step) => step.open)
    .map((step) => step.key);

test("steps open in order, and never before what they need", () => {
  expect(open(NOTHING)).toEqual(["terms"]);
  const offered = { ...NOTHING, offeredAt: 1 };
  expect(open(offered)).toEqual(["agree"]);
  // Once they agree, they go on to the brief while you make the account.
  const agreed = { ...offered, agreedAt: 2 };
  expect(open(agreed)).toEqual(["brief", "account"]);
  expect(stepProblem(agreed, "pay")).toContain("say what to advertise");
  const briefed = { ...agreed, briefAt: 3 };
  expect(open(briefed)).toEqual(["pay", "account"]);
});

test("ads cannot be turned on before the first payment has cleared", () => {
  const ready = {
    ...NOTHING,
    offeredAt: 1,
    agreedAt: 2,
    briefAt: 3,
    subscribed: true,
    externalId: "1234567890",
    cardLast4: "1234",
    capsAt: 4,
  };
  // They went through the payment page, but the bank has not sent the money.
  expect(stepProblem(ready, "launch")).toContain("first payment clears");
  expect(open(ready)).toEqual(["funded"]);
  expect(stepProblem({ ...ready, fundedAt: 5 }, "launch")).toBeNull();
});

test("a paid month with every step skipped still cannot launch", () => {
  expect(stepProblem({ ...NOTHING, offeredAt: 1, fundedAt: 5 }, "launch")).toContain("build the campaigns");
});

test("the card limit sits above the budget, so an honest charge is never refused", () => {
  expect(cardLimitFor(30_000)).toBe(37_500);
  expect(cardLimitFor(50_000)).toBe(62_500);
  expect(cardLimitFor(33_300)).toBe(42_500); // $416.25 rounds up to the next $25
});

test("the terms name the budget, the fee and the total, and keep them apart", () => {
  const text = adTermsText("Acme Roofing", "Studio", standardAds(50_000)).join("\n");
  expect(text).toContain("$500 each month");
  expect(text).toContain("Management fee: $100 each month");
  expect(text).toContain("$600 is taken from your bank account");
  expect(text).toContain("as its agent");
});

test("a brief needs what an ad cannot be written without", () => {
  expect(briefProblem({ services: "", area: "Benicia", phone: "707 555 0100", notes: "" })).toContain("calls about");
  expect(briefProblem({ services: "Roof repair", area: "Benicia", phone: "555 0100", notes: "" })).toContain(
    "area code",
  );
  expect(briefProblem({ services: "Roof repair", area: "Benicia", phone: "(707) 555-0100", notes: "" })).toBeNull();
});

test("a day is the account's own day, not Greenwich's", () => {
  // 03:00 UTC on Christmas Day is still the evening of the 24th in California.
  expect(dayIn("America/Los_Angeles", Date.UTC(2026, 11, 25, 3))).toBe("2026-12-24");
  expect(shiftDay("2026-03-01", -14)).toBe("2026-02-15");
  expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
});

test("a year's Stripe figures: gross is before refunds and fees", () => {
  const at = Date.UTC(2026, 5, 10) / 1000;
  const year = stripeYear([
    { category: "charge", amount: 60_000, fee: 500, created: at },
    { category: "charge", amount: 14_900, fee: 462, created: at },
    { category: "refund", amount: -14_900, fee: 0, created: at },
    { category: "dispute", amount: -60_000, fee: 1500, created: at },
    { category: "dispute_reversal", amount: 60_000, fee: -1500, created: at },
    { category: "fee", amount: -200, fee: 0, created: at },
    { category: "payout", amount: -50_000, fee: 0, created: at },
  ]);
  expect(year.gross).toBe(74_900);
  expect(year.refunds).toBe(14_900);
  expect(year.disputes).toBe(0);
  expect(year.fees).toBe(1162);
  expect(year.months[5]).toBe(74_900);
});

test("ad money passed to Google comes off, so only the fee is left as income", () => {
  const lines = [
    { kind: "paid", cents: 60_000, date: "2026-11-01" },
    { kind: "fee", cents: 10_000, date: "2026-11-01" },
    { kind: "spend", cents: 48_000, date: "2026-11-30" },
    { kind: "paid", cents: 60_000, date: "2027-01-02" },
  ] as const;
  const ads = adYear(lines, 2026);
  expect(ads).toEqual({ received: 60_000, spent: 48_000, fees: 10_000, returned: 0, held: 2000 });
  const sheet = worksheet(
    stripeYear([{ category: "charge", amount: 60_000, fee: 500, created: Date.UTC(2026, 10, 1, 12) / 1000 }]),
    ads,
    costYear([], 2026),
  );
  const left = sheet.find((line) => line.label === "Left after these")!;
  // $600 in, $480 to Google, $5 to Stripe.
  expect(left.cents).toBe(11_500);
  expect(
    taxCsv(
      2026,
      sheet,
      Array.from({ length: 12 }, () => 0),
    ),
  ).toContain('"Gross receipts","Schedule C, line 1",600.00');
});

test("recorded costs come off too, and anyone paid for their work is counted against the 1099 threshold", () => {
  const paid = (cents: number, method: "cash" | "venmo", payee = "Sam Rivera", photographerId: string | null = "p1") =>
    ({ cents, kind: "photography", payee, method, photographerId, w9On: null }) as const;
  const costs = costYear(
    [
      paid(40_000, "cash"),
      paid(120_000, "venmo", "Samuel Rivera"),
      paid(35_000, "cash", "Jo Park", null),
      { cents: 2000, kind: "software", payee: "Figma", method: "card", photographerId: null, w9On: null },
    ],
    2026,
  );
  expect(costs.total).toBe(197_000);
  expect(costs.kinds.map((one) => [one.kind, one.cents])).toEqual([
    ["photography", 195_000],
    ["software", 2000],
  ]);
  // One photographer under two spellings is one payee; software is not a person paid for work.
  expect(costs.payees).toEqual([
    { name: "Sam Rivera", photographerId: "p1", cents: 160_000, byApp: 120_000, hasW9: false, form: "near" },
    { name: "Jo Park", photographerId: null, cents: 35_000, byApp: 0, hasW9: false, form: "clear" },
  ]);
  const sheet = worksheet(
    stripeYear([{ category: "charge", amount: 300_000, fee: 0, created: Date.UTC(2026, 5, 1, 12) / 1000 }]),
    adYear([], 2026),
    costs,
  );
  expect(sheet.find((line) => line.label === "Photographers")!.cents).toBe(195_000);
  expect(sheet.find((line) => line.label === "Left after these")!.cents).toBe(103_000);
});
