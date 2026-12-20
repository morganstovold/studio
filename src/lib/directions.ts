import type { Brief } from "./design.ts";

/**
 * Art directions. Left alone, Claude makes every site in the same safe style, so each new site is dealt three of
 * these and the art director picks the one that suits the business. Sites made recently are kept out of the deal.
 */
export interface Direction {
  readonly key: string;
  readonly name: string;
  /** What it feels like, and what carries it. */
  readonly feel: string;
  /** Type families on Google Fonts that suit it. A few are offered each time, in a different order. */
  readonly display: readonly string[];
  readonly text: readonly string[];
  /** The settings that make it what it is. The art director may bend one or two. */
  readonly look: string;
  /** Kinds of organization it would be wrong for. */
  readonly not?: RegExp;
}

const GENTLE =
  /care|senior|elder|hospice|funeral|memorial|dent|medic|clinic|doctor|pediatr|therap|counsel|church|faith|ministry/i;
const FORMAL = /law|attorney|legal|account|insur|financ|funeral|memorial|bank|wealth/i;

export const DIRECTIONS: readonly Direction[] = [
  {
    key: "poster",
    name: "Poster",
    feel: "Loud and glad. Huge condensed or heavy capitals, whole sections in solid brand color, tiles of color, big photos of people in motion.",
    display: [
      "Big Shoulders Display",
      "Anton",
      "Bebas Neue",
      "Barlow Condensed",
      "Oswald",
      "Archivo Black",
      "Sofia Sans Extra Condensed",
      "League Gothic",
    ],
    text: ["Figtree", "Barlow", "Archivo", "Public Sans", "Sofia Sans"],
    look: "header bar on the brand color, headings left, even rhythm, no lines, plain photos with square corners, caps buttons. Openings frame or split on-brand. Uses tiles.",
    not: new RegExp(`${GENTLE.source}|${FORMAL.source}`, "i"),
  },
  {
    key: "magazine",
    name: "Magazine",
    feel: "Calm and well read, like a good print magazine. A refined serif headline, small quiet sans text, headings standing in their own left column, thin rules, a lot of white, photos with captions.",
    display: [
      "Fraunces",
      "Newsreader",
      "Instrument Serif",
      "Playfair Display",
      "DM Serif Display",
      "Young Serif",
      "Gloock",
      "Libre Caslon Display",
    ],
    text: ["Instrument Sans", "Hanken Grotesk", "DM Sans", "Karla", "Albert Sans", "Source Sans 3"],
    look: "header center on light, headings aside, airy rhythm, hair lines, plain or matted photos, soft or square corners, arrow buttons. Openings stack or split. Uses list, statement, quote, beside.",
  },
  {
    key: "workshop",
    name: "Workshop",
    feel: "Sturdy and practical, like a well-kept shop. Slab or industrial type, dark grounds, a thick rule above every heading, tight spacing, big figures.",
    display: [
      "Zilla Slab",
      "Bitter",
      "Roboto Slab",
      "Rokkitt",
      "Alfa Slab One",
      "Saira Condensed",
      "Chivo",
      "Archivo Narrow",
    ],
    text: ["Source Sans 3", "IBM Plex Sans", "Chivo", "Public Sans", "Work Sans"],
    look: "header bar on dark, headings aside or left, tight rhythm, bars, plain photos, square corners, caps buttons. Openings frame on-dark, split or trio. Uses facts, steps, gallery, tiles.",
    not: GENTLE,
  },
  {
    key: "gallery",
    name: "Gallery",
    feel: "The photographs do the talking. Very few words, a modest headline, a quiet centered header, wide photos from edge to edge, much space.",
    display: [
      "Cormorant Garamond",
      "Instrument Serif",
      "Sora",
      "Outfit",
      "Syne",
      "Familjen Grotesk",
      "Unbounded",
      "Epilogue",
    ],
    text: ["Outfit", "Figtree", "Mulish", "Manrope", "Onest", "DM Sans"],
    look: "header center on light, headings center, airy rhythm, no lines, plain photos, square corners, plain buttons, motion rise. Openings over or stack center. Uses band, gallery, cards, statement. Only when there are at least five strong photos.",
  },
  {
    key: "neighbor",
    name: "Neighborly",
    feel: "Warm and easy, like a favorite local shop. A softly tinted background, round corners, a friendly rounded sans, centered headings, gentle colors with one bright one.",
    display: [
      "Bricolage Grotesque",
      "Nunito",
      "Lexend",
      "Rubik",
      "Plus Jakarta Sans",
      "Urbanist",
      "Red Hat Display",
      "Outfit",
    ],
    text: ["Nunito Sans", "Figtree", "Lexend", "Rubik", "Mulish", "Be Vietnam Pro"],
    look: "header bar on light, headings center, even rhythm, no lines, plain photos, round corners, plain buttons, motion rise. Openings split on-surface, trio or frame arch. Uses cards boxed, quotes, faq, steps.",
    not: FORMAL,
  },
  {
    key: "grid",
    name: "Grid",
    feel: "Exact and modern, in the Swiss manner. One grotesque family in two weights, black on white with a single vivid color, everything on the left edge, thin rules, tight spacing.",
    display: [
      "Archivo",
      "Schibsted Grotesk",
      "Hanken Grotesk",
      "Libre Franklin",
      "Familjen Grotesk",
      "Onest",
      "Manrope",
      "Epilogue",
    ],
    text: ["Archivo", "Schibsted Grotesk", "Hanken Grotesk", "Libre Franklin", "Onest", "IBM Plex Sans"],
    look: "header bar on light, headings aside, tight rhythm, hair lines or bars, plain or mono photos, square corners, arrow buttons. The display and text family may be the same. Openings stack or split. Uses list, facts, details, statement.",
  },
  {
    key: "heritage",
    name: "Heritage",
    feel: "Established and trusted, like a firm with its name in gold on the window. A classic serif, the name centered at the top, one deep color, photos with a white border like prints, thin rules.",
    display: [
      "Libre Caslon Text",
      "EB Garamond",
      "Cormorant Garamond",
      "Playfair Display",
      "Spectral",
      "Lora",
      "Crimson Pro",
      "Petrona",
    ],
    text: ["Source Sans 3", "Libre Franklin", "Karla", "Spectral", "Literata", "Public Sans"],
    look: "header center on the brand color or dark, headings center or left, even rhythm, hair lines, matted photos, square or soft corners, caps buttons. Openings split on-brand or over. Uses facts, quote, list, beside, details.",
  },
  {
    key: "night",
    name: "After dark",
    feel: "The whole page on a near-black ground, light type, one glowing color. Photos stand out like a lit shop window.",
    display: [
      "Sora",
      "Unbounded",
      "Syne",
      "Bricolage Grotesque",
      "Barlow Condensed",
      "Saira Condensed",
      "Red Hat Display",
      "Oswald",
    ],
    text: ["Manrope", "Sora", "Onest", "Figtree", "Barlow", "Be Vietnam Pro"],
    look: "the background and surface colors are both very dark and the ink is light. Header bar on dark, headings left, even rhythm, hair lines, plain photos, soft corners, plain or arrow buttons, motion rise. Openings over or split. Uses gallery, band, facts, tiles.",
    not: GENTLE,
  },
  {
    key: "bright",
    name: "Daylight",
    feel: "Clean and light, like a room with big windows. Mostly white, one fresh color, a light geometric sans at a generous size, round photos corners, much space.",
    display: [
      "Plus Jakarta Sans",
      "Outfit",
      "Urbanist",
      "Lexend",
      "Manrope",
      "Albert Sans",
      "Figtree",
      "Red Hat Display",
    ],
    text: ["Plus Jakarta Sans", "Albert Sans", "Figtree", "Mulish", "DM Sans", "Be Vietnam Pro"],
    look: "header bar on light, headings left or center, airy rhythm, no lines, plain photos, round corners, plain buttons. Openings split on-surface, stack inset or trio. Uses cards, steps, faq, beside, quotes.",
  },
  {
    key: "block",
    name: "Color block",
    feel: "Two strong colors take turns filling the screen. A heavy geometric sans, square corners, no rules and no gray.",
    display: ["Archivo Black", "Unbounded", "Syne", "Lexend", "Sora", "Epilogue", "Bricolage Grotesque", "Chivo"],
    text: ["Epilogue", "Lexend", "Sora", "Work Sans", "Figtree", "Archivo"],
    look: "the accent is a second strong color, far from the brand color. Header bar on the brand color, headings left, even rhythm, no lines, plain photos, square corners, plain buttons. Sections alternate between on-brand, on-accent, light and on-dark. Openings frame or split on-brand. Uses tiles, statement, facts, close.",
    not: new RegExp(`${GENTLE.source}|${FORMAL.source}`, "i"),
  },
  {
    key: "press",
    name: "Black and white",
    feel: "Like a good newspaper. Every photo in black and white, which makes uneven photos look like one set, a strong serif or grotesque headline, one spot of color for buttons only.",
    display: [
      "Playfair Display",
      "Gloock",
      "Newsreader",
      "Bitter",
      "Libre Franklin",
      "Archivo Narrow",
      "Oswald",
      "Young Serif",
    ],
    text: ["Libre Franklin", "Source Serif 4", "Newsreader", "IBM Plex Sans", "Public Sans", "Work Sans"],
    look: "header center on light, headings aside or left, even rhythm, bars or hair lines, mono photos, square corners, caps buttons. Openings split, stack or trio. Uses gallery, list, quote, facts, statement.",
  },
];

/** A number from a text, the same every time. */
function seeded(text: string): () => number {
  let state = 2166136261;
  for (const letter of text) state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: readonly T[], next: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** What a recent site looked like, in a few words. */
export interface Made {
  readonly direction?: string;
  readonly display: string;
  readonly text: string;
  readonly brand: string;
  readonly opening?: string;
}
export const madeOf = (brief: Brief): Made => ({
  ...(brief.direction ? { direction: brief.direction } : {}),
  display: brief.displayFont,
  text: brief.textFont,
  brand: brief.colors.brand,
  ...(brief.sections[0] ? { opening: brief.sections[0].pattern } : {}),
});

/**
 * Three directions for one site. `seed` changes with every new attempt, so starting over deals again.
 * Directions used by the sites made most recently are left out while enough others remain.
 */
export function deal(seed: string, about: string, recent: readonly Made[]): Direction[] {
  const next = seeded(seed);
  const fits = DIRECTIONS.filter((d) => !d.not?.test(about));
  const used = new Set(recent.slice(0, 4).map((m) => m.direction));
  const fresh = fits.filter((d) => !used.has(d.key));
  return shuffled(fresh.length >= 3 ? fresh : fits, next).slice(0, 3);
}

/** The deal and the recent sites as the art director reads them. */
export function dealt(seed: string, about: string, recent: readonly Made[]): string {
  const next = seeded(`${seed} type`);
  const taken = new Set(recent.slice(0, 6).flatMap((m) => [m.display, m.text]));
  const offer = (families: readonly string[]) => {
    const free = families.filter((f) => !taken.has(f));
    return shuffled(free.length >= 3 ? free : families, next)
      .slice(0, 4)
      .join(", ");
  };
  const cards = deal(seed, about, recent).map(
    (d) =>
      `${d.key}: "${d.name}". ${d.feel}\n  Usually: ${d.look}\n  Display type such as ${offer(d.display)}. Text type such as ${offer(d.text)}.`,
  );
  const before = recent
    .slice(0, 6)
    .map(
      (m) =>
        `- ${m.direction ?? "no direction"}, ${m.display} with ${m.text}, brand color ${m.brand}${m.opening ? `, ${m.opening} opening` : ""}`,
    );
  return `DIRECTIONS DEALT FOR THIS SITE
The studio never makes the same site twice, so every site starts from one of three directions dealt at random. Choose the one that suits this business and its photos best, name it in "direction", and commit to it: a visitor should be able to tell which one it is. Translate it for them rather than copying it, and bend a setting when their photos or facts ask for it.
${cards.join("\n")}${
    before.length
      ? `\n\nSITES THE STUDIO MADE RECENTLY
Put side by side with these, the new site must not look like a relative. Use other type families, another opening than the last two, and a brand color that is clearly different unless their logo decides it.
${before.join("\n")}`
      : ""
  }`;
}
