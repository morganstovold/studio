type Plain = Record<string, unknown>;
const isPlain = (value: unknown): value is Plain =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/** Rewrites every copy of some records inside a loaded answer. Parts that do not change keep their identity. */
function walk(value: unknown, visit: (record: Plain) => unknown): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const next: unknown[] = [];
    for (const item of value) {
      const out = walk(item, visit);
      if (out !== item) changed = true;
      if (out !== undefined || item === undefined) next.push(out);
    }
    return changed ? next : value;
  }
  if (!isPlain(value)) return value;
  const seen = typeof value.id === "string" ? visit(value) : value;
  if (!isPlain(seen)) return seen;
  let next = seen;
  for (const [key, child] of Object.entries(seen)) {
    if (typeof child !== "object" || child === null) continue;
    const out = walk(child, visit);
    // A record that stands on its own, not in a list, stays until the screen moves on.
    if (out === child || out === undefined) continue;
    if (next === seen) next = { ...seen };
    next[key] = out;
  }
  return next;
}

/** Only fields a copy already shows are changed, so a short version of a record stays short. */
export const patched = <T>(data: T, id: string, values: Plain): T =>
  walk(data, (record) => {
    if (record.id !== id) return record;
    const known = Object.entries(values).filter(([key]) => key in record);
    return known.length ? { ...record, ...Object.fromEntries(known) } : record;
  }) as T;

/** Takes records out of every list they are in. */
export const without = <T>(data: T, ids: ReadonlySet<string>): T =>
  (Array.isArray(data) || isPlain(data)
    ? walk(data, (record) => (record !== data && ids.has(record.id as string) ? undefined : record))
    : data) as T;
