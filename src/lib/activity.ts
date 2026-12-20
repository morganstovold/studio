/** One thing that was found or done during a step. */
export interface Note {
  readonly text: string;
  /** Colors to show beside it. */
  readonly colors?: readonly string[];
  /** Numbers of the prototype's pictures to show beside it. */
  readonly pictures?: readonly number[];
}
/** What a build says about itself while a page is being made. */
export type Progress =
  /** Every step there will be, told once at the start. */
  | { readonly plan: readonly string[] }
  /** The sections the page will have, told once they are decided. */
  | { readonly parts: readonly string[] }
  | { readonly step: string }
  | { readonly note: Note }
  | { readonly thought: string }
  | { readonly html: string };

export interface Stage {
  readonly title: string;
  readonly since: number;
  readonly until?: number;
  readonly notes: readonly Note[];
}
export interface Activity {
  readonly since: number;
  readonly plan: readonly string[];
  readonly parts: readonly string[];
  readonly stages: readonly Stage[];
  /** What Claude is thinking about right now. */
  readonly thought: string;
  /** The page so far. Empty while Claude reads and plans. */
  readonly html: string;
}

export const STEPS = {
  read: "Reading their website",
  plan: "Planning the page",
  photos: "Finding photos",
  build: "Building the page",
  check: "Checking it on six screen sizes",
  fix: "Fixing what the check found",
  change: "Making the change",
} as const;
/** After this long without an end, a build is taken to be dead and may be started again. */
export const STALLED = 20 * 60_000;
export const isBuilding = (buildingAt: number | null) => buildingAt !== null && Date.now() - buildingAt < STALLED;

export const nothing = (since: number): Activity => ({
  since,
  plan: [],
  parts: [],
  stages: [],
  thought: "",
  html: "",
});

/** How many of the planned sections are written, and the one being written now. */
export const partsDone = (html: string) =>
  Math.max(0, [...html.matchAll(/<(?:section|footer)\b[^>]*\sdata-section=/gi)].length - 1);

/** Roughly how long each step takes, in seconds. Only used to draw how far along it is. */
const USUAL: Record<string, number> = {
  [STEPS.read]: 15,
  [STEPS.plan]: 75,
  [STEPS.photos]: 10,
  [STEPS.build]: 130,
  [STEPS.check]: 25,
  [STEPS.fix]: 90,
  [STEPS.change]: 60,
};
const usual = (title: string) => USUAL[title] ?? 30;

/** How far along it is, from 0 to 100. A step that runs long slows down instead of claiming to be done. */
export function percent(now: Activity, at: number): number {
  const current = now.stages.at(-1);
  const all = now.plan.length ? now.plan : now.stages.map((s) => s.title);
  if (!current || !all.length) return 0;
  const place = Math.max(0, all.lastIndexOf(current.title));
  const total = all.reduce((sum, title) => sum + usual(title), 0);
  const before = all.slice(0, place).reduce((sum, title) => sum + usual(title), 0);
  const waited = 1 - Math.exp((-1.6 * Math.max(0, at - current.since)) / 1000 / usual(current.title));
  const written =
    current.title === STEPS.build && now.html && now.parts.length
      ? 0.35 + 0.65 * Math.min(1, partsDone(now.html) / now.parts.length)
      : 0;
  return Math.min(98, Math.round(((before + usual(current.title) * Math.max(written, waited * 0.9)) / total) * 100));
}

const onLast = (stages: readonly Stage[], change: (last: Stage) => Stage) =>
  stages.map((stage, i) => (i === stages.length - 1 ? change(stage) : stage));
const begin = (now: Activity, title: string, at: number): Activity => ({
  ...now,
  thought: "",
  stages: [...onLast(now.stages, (last) => ({ ...last, until: at })), { title, since: at, notes: [] }],
});

/** Adds what was just said to the story so far. */
export function follow(now: Activity, said: Progress, at: number): Activity {
  if ("step" in said) return begin(now, said.step, at);
  if ("note" in said)
    return { ...now, stages: onLast(now.stages, (last) => ({ ...last, notes: [...last.notes, said.note] })) };
  // Only the end is shown, so there is no need to keep all of it.
  if ("thought" in said) return { ...now, thought: (now.thought + said.thought).slice(-4000) };
  if ("html" in said) {
    const html = now.html + said.html;
    // Notes for the studio follow the page, and are not part of it. The end tag stays, to know that it has ended.
    const end = html.search(/<\/html\s*>/i);
    return { ...now, thought: "", html: end < 0 ? html : `${html.slice(0, end)}</html>` };
  }
  if ("plan" in said) return { ...now, plan: said.plan };
  if ("parts" in said) return { ...now, parts: said.parts };
  return now;
}

/** The newest part of a thought, as plain text. A heading alone is shown with what came before it. */
export function newest(thought: string): string {
  const parts = thought
    .replace(/\*\*|__|`|^#+\s*/gm, "")
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  const last = parts.at(-1) ?? "";
  return last.length < 60 && parts.length > 1 ? `${parts.at(-2)}\n${last}` : last;
}
