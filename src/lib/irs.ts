/** The IRS list of exempt organizations, one CSV a state, published monthly. */
export const irsUrl = (state: string) => `https://www.irs.gov/pub/irs-soi/eo_${state.toLowerCase()}.csv`;

export interface IrsCharity {
  readonly ein: string;
  readonly name: string;
  readonly address: string;
  readonly city: string;
  readonly state: string;
  readonly ntee: string | null;
  readonly revenue: number | null;
  readonly assets: number | null;
  readonly filedThrough: number | null;
}

/** Splits one CSV line. The file has no line breaks inside fields. */
export function csvLine(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      out.push(field);
      field = "";
    } else field += c;
  }
  out.push(field);
  return out;
}

const PRIVATE_FOUNDATIONS = new Set(["02", "03", "04"]);
const number = (text: string | undefined) => (text && /^-?\d+$/.test(text) ? Number(text) : null);

/** Reads a header line, then keeps the public charities of the wanted cities. */
export function irsReader(header: string, cities: ReadonlySet<string>) {
  const at = new Map(csvLine(header.trim()).map((name, index) => [name, index]));
  for (const name of ["EIN", "NAME", "CITY", "SUBSECTION", "FOUNDATION", "REVENUE_AMT"]) {
    if (!at.has(name)) throw new Error(`The IRS file has changed: the ${name} column is missing.`);
  }
  return (line: string): IrsCharity | undefined => {
    const cells = csvLine(line.trim());
    const get = (name: string) => cells[at.get(name) ?? -1]?.trim() ?? "";
    if (!cities.has(get("CITY").toUpperCase())) return undefined;
    if (get("SUBSECTION") !== "03" || PRIVATE_FOUNDATIONS.has(get("FOUNDATION"))) return undefined;
    return {
      ein: get("EIN"),
      name: get("NAME"),
      address: `${get("STREET")}, ${get("CITY")}, ${get("STATE")} ${get("ZIP").slice(0, 5)}`,
      city: get("CITY"),
      state: get("STATE"),
      ntee: get("NTEE_CD") || null,
      revenue: number(get("REVENUE_AMT")),
      assets: number(get("ASSET_AMT")),
      filedThrough: number(get("TAX_PERIOD")) || null,
    };
  };
}
