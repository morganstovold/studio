/**
 * The towns of a state: where each one is, how many people live there, and what a household there earns in a
 * year. From two free public lists, the Census Bureau's gazetteer (places and their coordinates) and Census
 * Reporter (the Bureau's yearly survey figures). Used to search the towns around a city, and to give a lead in a
 * well-off town a little credit: local businesses there tend to have more to spend.
 */

export interface Town {
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  /** People living there, when the survey says. */
  readonly people?: number;
  /** Median household income in dollars a year, when the survey says. */
  readonly income?: number;
}

/** The Census Bureau's two-digit number for each state. */
export const STATE_NUMBER: Record<string, string> = {
  AL: "01",
  AK: "02",
  AZ: "04",
  AR: "05",
  CA: "06",
  CO: "08",
  CT: "09",
  DE: "10",
  DC: "11",
  FL: "12",
  GA: "13",
  HI: "15",
  ID: "16",
  IL: "17",
  IN: "18",
  IA: "19",
  KS: "20",
  KY: "21",
  LA: "22",
  ME: "23",
  MD: "24",
  MA: "25",
  MI: "26",
  MN: "27",
  MS: "28",
  MO: "29",
  MT: "30",
  NE: "31",
  NV: "32",
  NH: "33",
  NJ: "34",
  NM: "35",
  NY: "36",
  NC: "37",
  ND: "38",
  OH: "39",
  OK: "40",
  OR: "41",
  PA: "42",
  RI: "44",
  SC: "45",
  SD: "46",
  TN: "47",
  TX: "48",
  UT: "49",
  VT: "50",
  VA: "51",
  WA: "53",
  WV: "54",
  WI: "55",
  WY: "56",
};

export const gazetteerUrl = (number: string) =>
  `https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_${number}.txt`;
export const surveyUrl = (number: string) =>
  `https://api.censusreporter.org/1.0/data/show/latest?table_ids=B19013,B01003&geo_ids=160%7C04000US${number}`;

/** "Benicia city" and "El Dorado Hills CDP" are Benicia and El Dorado Hills to everyone who lives there. */
const plain = (name: string) =>
  name
    .replace(/ \((balance|pt\.?)\)$/i, "")
    .replace(/ (city|town|village|borough|municipality|CDP|city and county)$/i, "")
    .trim();

interface Survey {
  readonly data?: Record<
    string,
    {
      readonly B19013?: { readonly estimate?: Record<string, number | null> };
      readonly B01003?: { readonly estimate?: Record<string, number | null> };
    }
  >;
}

/** Joins the two lists on the Bureau's own number for each place. */
export function townsFrom(gazetteer: string, survey: unknown): Town[] {
  const figures = (survey as Survey | null)?.data ?? {};
  const [head, ...lines] = gazetteer.split("\n");
  const columns = (head ?? "").split("\t").map((one) => one.trim());
  const at = (name: string) => columns.indexOf(name);
  const [id, named, lat, lon] = [at("GEOID"), at("NAME"), at("INTPTLAT"), at("INTPTLONG")];
  if (id < 0 || named < 0 || lat < 0 || lon < 0) return [];
  const towns: Town[] = [];
  for (const line of lines) {
    const cells = line.split("\t").map((one) => one.trim());
    const where = [Number(cells[lat]), Number(cells[lon])] as const;
    if (!cells[named] || !Number.isFinite(where[0]) || !Number.isFinite(where[1])) continue;
    const row = figures[`16000US${cells[id]}`];
    const income = row?.B19013?.estimate?.B19013001;
    const people = row?.B01003?.estimate?.B01003001;
    towns.push({
      name: plain(cells[named]),
      lat: where[0],
      lon: where[1],
      // The survey writes a figure it cannot give as a negative number.
      ...(income && income > 0 ? { income: Math.round(income) } : {}),
      ...(people && people > 0 ? { people: Math.round(people) } : {}),
    });
  }
  return towns;
}

const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();
export const townNamed = (towns: readonly Town[], name: string): Town | undefined =>
  // Two places can share a name in one state. The larger is the one people mean.
  towns.filter((one) => same(one.name, name)).toSorted((a, b) => (b.people ?? 0) - (a.people ?? 0))[0];

/** Miles between two points, as the crow flies. */
export function milesBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** A town with fewer people than this has too few businesses to be worth a search of its own. */
export const WORTH_SEARCHING = 5000;

/** The towns within some miles of one, nearest first, itself included. */
export function townsNear(towns: readonly Town[], name: string, miles: number): (Town & { readonly miles: number })[] {
  const middle = townNamed(towns, name);
  if (!middle) return [];
  const seen = new Set<string>();
  return towns
    .map((one) => ({ ...one, miles: milesBetween(middle, one) }))
    .filter((one) => one.miles <= miles && (same(one.name, name) || (one.people ?? 0) >= WORTH_SEARCHING))
    .toSorted((a, b) => a.miles - b.miles)
    .filter((one) => !seen.has(one.name.toUpperCase()) && seen.add(one.name.toUpperCase()));
}

/** What a town's income adds to a lead, and why. Nothing below the middle of the range. */
export function areaCredit(income: number | null | undefined): { points: number; why: string } | undefined {
  if (!income) return undefined;
  const points = income >= 170_000 ? 4 : income >= 135_000 ? 3 : income >= 110_000 ? 2 : 0;
  if (!points) return undefined;
  return {
    points,
    why: `A typical household in their town earns about $${(Math.round(income / 1000) * 1000).toLocaleString("en-US")} a year, so local businesses tend to have more to spend.`,
  };
}
