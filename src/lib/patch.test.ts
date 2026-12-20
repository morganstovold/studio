import { expect, test } from "bun:test";

import { patched, without } from "./patch.ts";

const company = { id: "c1", name: "Pond Trust" };
const data = {
  company,
  deals: [
    { id: "d1", stage: "lead" },
    { id: "d2", stage: "won" },
  ],
  notes: [{ id: "n1" }],
};

test("a change shows in every copy and leaves the rest alone", () => {
  const next = patched(data, "d1", { stage: "talking", secret: true });
  expect(next.deals).toEqual([
    { id: "d1", stage: "talking" },
    { id: "d2", stage: "won" },
  ]);
  expect(next.company).toBe(company);
  expect(next.deals[1]).toBe(data.deals[1]!);
  expect(patched(data, "nobody", { stage: "x" })).toBe(data);
});

test("deleted records leave their lists", () => {
  expect(without(data, new Set(["d1", "n1"]))).toEqual({ company, deals: [{ id: "d2", stage: "won" }], notes: [] });
  expect(without(data, new Set(["c1"]))).toBe(data);
  expect(without([company], new Set(["c1"]))).toEqual([]);
  expect(without(undefined, new Set(["c1"]))).toBeUndefined();
});
