import { expect, test } from "bun:test";

import {
  AD_DEFAULTS,
  balanceOf,
  centsFromMicros,
  dailyBudget,
  daysLeft,
  feeOf,
  microsFromCents,
  monthlyCharge,
  mustPause,
  pace,
  standardAds,
  termsProblem,
  totals,
} from "./ads.ts";

test("the fee is a share of the budget, and never under the minimum", () => {
  expect(feeOf(standardAds(30_000))).toBe(7500); // 20% is $60, so the $75 minimum
  expect(feeOf(standardAds(37_500))).toBe(7500); // where the two meet
  expect(feeOf(standardAds(100_000))).toBe(20_000);
  expect(monthlyCharge(standardAds(100_000))).toBe(120_000);
});

test("terms that cannot be used say why", () => {
  expect(termsProblem(standardAds())).toBeNull();
  expect(termsProblem(standardAds(AD_DEFAULTS.budgetMin - 1))).toContain("smallest ad budget");
  expect(termsProblem({ budget: 50_000, feePercent: 120, feeMin: 0 })).toContain("percent");
  expect(termsProblem({ budget: 50_000, feePercent: 20, feeMin: -1 })).toContain("smallest fee");
});

test("a month of daily budgets never comes to more than was paid for", () => {
  for (const monthly of [30_000, 45_000, 100_000, 123_456]) {
    expect(dailyBudget(monthly) * 30.4).toBeLessThanOrEqual(monthly);
    expect((dailyBudget(monthly) + 1) * 30.4).toBeGreaterThan(monthly);
  }
});

test("the balance is what was paid, less what was spent, taken as a fee or given back", () => {
  const lines = [
    { kind: "paid", cents: 37_500 },
    { kind: "fee", cents: 7500 },
    { kind: "spend", cents: 9870 },
    { kind: "spend", cents: 1010 },
    { kind: "adjust", cents: -120 },
    { kind: "refund", cents: 1000 },
  ] as const;
  expect(balanceOf(lines)).toBe(18_000);
  expect(balanceOf([])).toBe(0);
});

test("ads pause while two days are still unpaid for, not after the money is gone", () => {
  const daily = dailyBudget(30_000);
  expect(daily).toBe(986);
  expect(mustPause(daily * 2, daily)).toBe(false);
  expect(mustPause(daily * 2 - 1, daily)).toBe(true);
  expect(daysLeft(daily * 5 + 3, daily)).toBe(5);
  expect(daysLeft(-40, daily)).toBe(0);
  expect(daysLeft(500, 0)).toBe(0);
});

test("pace compares the spend with an even month", () => {
  expect(pace(15_000, 30_000, 15, 30)).toBe(1);
  expect(pace(18_000, 30_000, 15, 30)).toBe(1.2);
  expect(pace(0, 30_000, 1, 31)).toBe(0);
});

test("totals add the days up and work out the cost of a click and of a call", () => {
  const days = [
    { date: "2026-12-01", impressions: 400, clicks: 20, conversions: 2, spend: 3000 },
    { date: "2026-12-02", impressions: 600, clicks: 30, conversions: 1, spend: 4500 },
  ];
  expect(totals(days)).toEqual({
    impressions: 1000,
    clicks: 50,
    conversions: 3,
    spend: 7500,
    perClick: 150,
    perConversion: 2500,
  });
  expect(totals([]).perClick).toBeNull();
});

test("Google's millionths of a dollar and cents", () => {
  expect(centsFromMicros(12_340_000)).toBe(1234);
  expect(microsFromCents(986)).toBe(9_860_000);
});
