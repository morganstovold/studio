/**
 * Photo shoots: the words for their choices, the rules a delivered file must meet, and the two pieces of arithmetic
 * the server needs: a file's CRC-32, and a zip written as a stream.
 *
 * Nothing here touches a database or a bucket, so all of it can be tested.
 */
import type { ExpenseKind, PayMethod, ShootKind, ShootStatus } from "../db/schema.ts";

/**
 * The kinds of shoot and the standard package for each: what the client gets, what they pay, and what the
 * photographer is usually paid. A new shoot starts from these and either figure can be changed for one job. The
 * prices live here and nowhere else.
 */
export const SHOOT_KINDS: {
  value: ShootKind;
  label: string;
  /** What the client gets, as the quote says it. Empty for a shoot with no standard package. */
  covers: string;
  /** What the client pays, in cents, or 0 where the price is worked out for each job. */
  priceCents: number;
  /** What the photographer is usually paid, in cents. */
  feeCents: number;
}[] = [
  {
    value: "site",
    label: "Site shoot",
    covers: "About 90 minutes at your business, and 25 finished photos.",
    priceCents: 495_00,
    feeCents: 350_00,
  },
  {
    value: "full",
    label: "Full shoot",
    covers: "A half day at up to two places or a job in progress, portraits of your team, and 50 finished photos.",
    priceCents: 895_00,
    feeCents: 600_00,
  },
  {
    value: "portraits",
    label: "Portraits",
    covers: "About 45 minutes, up to three people, and two finished portraits of each.",
    priceCents: 350_00,
    feeCents: 225_00,
  },
  {
    value: "event",
    label: "Event",
    covers: "Up to two hours at one event, and 40 finished photos.",
    priceCents: 595_00,
    feeCents: 400_00,
  },
  { value: "other", label: "Other", covers: "", priceCents: 0, feeCents: 0 },
];

export const shootKind = (kind: ShootKind) => SHOOT_KINDS.find((one) => one.value === kind)!;

export const SHOOT_STATUS: { value: ShootStatus; label: string; tone: "gray" | "amber" | "blue" | "green" | "red" }[] =
  [
    { value: "planned", label: "Planned", tone: "gray" },
    { value: "booked", label: "Booked", tone: "amber" },
    { value: "shot", label: "Shot, waiting for photos", tone: "amber" },
    { value: "delivered", label: "Photos delivered", tone: "blue" },
    { value: "used", label: "On the site", tone: "green" },
    { value: "cancelled", label: "Cancelled", tone: "red" },
  ];

export const STANDING = [
  { value: "trying", label: "Trying out" },
  { value: "trusted", label: "Trusted" },
  { value: "stopped", label: "No longer used" },
] as const;

export const PAY_METHODS: { value: PayMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "venmo", label: "Venmo" },
  { value: "zelle", label: "Zelle" },
  { value: "paypal", label: "PayPal" },
  { value: "check", label: "Check" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank transfer" },
  { value: "other", label: "Other" },
];

/** Each kind of cost, and where it usually goes on a Schedule C. The place is the usual one, to confirm. */
export const EXPENSE_KINDS: { value: ExpenseKind; label: string; where: string }[] = [
  { value: "photography", label: "Photographers", where: "Schedule C, line 11 (contract labor)" },
  { value: "contractor", label: "Other contractors", where: "Schedule C, line 11 (contract labor)" },
  { value: "software", label: "Software", where: "Schedule C, line 18 or Part V" },
  { value: "hosting", label: "Hosting and domains", where: "Schedule C, Part V (other expenses)" },
  { value: "advertising", label: "Your own advertising", where: "Schedule C, line 8" },
  { value: "equipment", label: "Equipment", where: "Schedule C, line 13 or 22" },
  { value: "travel", label: "Travel and mileage", where: "Schedule C, line 9 or 24a" },
  { value: "fees", label: "Fees and licences", where: "Schedule C, line 23 or Part V" },
  { value: "other", label: "Other", where: "Schedule C, Part V (other expenses)" },
];

/** People paid for their work get a 1099-NEC once a year's payments reach the threshold. */
export const PAID_FOR_WORK = new Set<ExpenseKind>(["photography", "contractor"]);

/**
 * What one person must be paid in a year before a 1099-NEC is due, in cents. It was $600 through 2025 and $2,000
 * from 2026; from 2027 it rises with inflation by an amount the IRS publishes each year, so later years show the
 * 2026 figure until this is updated.
 */
export const formThreshold = (year: number) => (year >= 2026 ? 2000_00 : 600_00);

/** Where a payee stands against the threshold: over it, within a quarter of it, or clear. */
export function formState(cents: number, year: number): "due" | "near" | "clear" {
  const at = formThreshold(year);
  return cents >= at ? "due" : cents >= at * 0.75 ? "near" : "clear";
}

/** The sizes kept beside each original: one for a grid, one to look at closely. */
export const PREVIEWS = [480, 1600] as const;
export type PhotoSize = (typeof PREVIEWS)[number] | "original";

/** A camera's JPEG at full size runs to 30 MB or so; this leaves room and still fits one request to a Worker. */
export const MAX_PHOTO_BYTES = 90 * 1024 * 1024;
/**
 * The most the photo resizer takes when it is handed a file directly. A larger photo is resized the other way
 * Cloudflare offers, by address, which takes up to 100 MB. See `resizer` in src/server/shoots.server.ts.
 */
export const DIRECT_BYTES = 20 * 1024 * 1024;
export const MOST_PHOTOS = 2000;

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
};

/** The kind of file a name says it is, or nothing when it is not a finished photo (a raw file, a sidecar, a video). */
export const photoType = (name: string): string | undefined =>
  TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ""];

/** A delivered file's own name without the folders it came in, and without the files a Mac hides in every zip. */
export function photoName(path: string): string | undefined {
  const name = path.split(/[\\/]/).pop() ?? "";
  if (!name || name.startsWith(".") || path.includes("__MACOSX/")) return undefined;
  return photoType(name) ? name.slice(-200) : undefined;
}

const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** Carries a CRC-32 across the pieces of a file. Start from 0 and pass each answer back in. */
export function crc32(bytes: Uint8Array, before = 0): number {
  let c = ~before >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

// ── A zip, written as it is sent ─────────────────────────────────────────────────────────────────────────────────

/**
 * One file for a zip. Its size and CRC are known before a byte is read, which is what lets the zip be streamed
 * straight from the bucket: nothing is held in memory and nothing is compressed (photos do not shrink).
 */
export interface ZipEntry {
  readonly name: string;
  readonly bytes: number;
  readonly crc: number;
  /** When the file was made, in milliseconds. */
  readonly at: number;
  readonly body: () => Promise<ReadableStream<Uint8Array>>;
}

const FOUR = 0xffffffff;
const encoder = new TextEncoder();

/** Two files in one zip cannot share a name, so a second "IMG_0012.jpg" becomes "IMG_0012 (2).jpg". */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const clean = name.replaceAll(/[\\/:*?"<>|]/g, "_");
    const count = (seen.get(clean.toLowerCase()) ?? 0) + 1;
    seen.set(clean.toLowerCase(), count);
    return count === 1 ? clean : clean.replace(/(\.[^.]*)?$/, (ext) => ` (${count})${ext}`);
  });
}

/** A date as a zip stores it: two 16-bit numbers, good to two seconds. */
function dosTime(at: number): [number, number] {
  const d = new Date(at);
  const year = Math.max(d.getUTCFullYear(), 1980);
  return [
    (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  ];
}

class Writer {
  private readonly view: DataView;
  private at = 0;
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer);
  }
  u16(value: number) {
    this.view.setUint16(this.at, value, true);
    this.at += 2;
    return this;
  }
  u32(value: number) {
    this.view.setUint32(this.at, value >>> 0, true);
    this.at += 4;
    return this;
  }
  u64(value: number) {
    this.view.setBigUint64(this.at, BigInt(value), true);
    this.at += 8;
    return this;
  }
  raw(value: Uint8Array) {
    this.bytes.set(value, this.at);
    this.at += value.length;
    return this;
  }
}

interface Named {
  readonly entry: ZipEntry;
  readonly name: Uint8Array;
}
const named = (entries: readonly ZipEntry[]): Named[] => {
  const names = uniqueNames(entries.map((entry) => entry.name));
  return entries.map((entry, i) => {
    if (entry.bytes >= FOUR) throw new Error(`${entry.name} is too large for an album download.`);
    return { entry, name: encoder.encode(names[i]) };
  });
};

function localHeader({ entry, name }: Named): Uint8Array {
  const [time, date] = dosTime(entry.at);
  return new Writer(new Uint8Array(30 + name.length))
    .u32(0x04034b50)
    .u16(20)
    .u16(0x0800) // names are UTF-8
    .u16(0) // stored, not compressed
    .u16(time)
    .u16(date)
    .u32(entry.crc)
    .u32(entry.bytes)
    .u32(entry.bytes)
    .u16(name.length)
    .u16(0)
    .raw(name).bytes;
}

/** The list at the end of a zip that says where each file starts. Past 4 GB or 65,535 files it uses the long form. */
function ending(list: readonly Named[], offsets: readonly number[], start: number): Uint8Array {
  const sizes = list.map(({ name }, i) => 46 + name.length + (offsets[i]! >= FOUR ? 12 : 0));
  const size = sizes.reduce((all, one) => all + one, 0);
  const long = list.length >= 0xffff || start >= FOUR || size >= FOUR;
  const w = new Writer(new Uint8Array(size + (long ? 76 : 0) + 22));
  list.forEach(({ entry, name }, i) => {
    const [time, date] = dosTime(entry.at);
    const far = offsets[i]! >= FOUR;
    w.u32(0x02014b50)
      .u16(far ? 45 : 20)
      .u16(far ? 45 : 20)
      .u16(0x0800)
      .u16(0)
      .u16(time)
      .u16(date)
      .u32(entry.crc)
      .u32(entry.bytes)
      .u32(entry.bytes)
      .u16(name.length)
      .u16(far ? 12 : 0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u32(0)
      .u32(far ? FOUR : offsets[i]!)
      .raw(name);
    if (far) w.u16(0x0001).u16(8).u64(offsets[i]!);
  });
  if (long) {
    w.u32(0x06064b50).u64(44).u16(45).u16(45).u32(0).u32(0).u64(list.length).u64(list.length).u64(size).u64(start);
    w.u32(0x07064b50)
      .u32(0)
      .u64(start + size)
      .u32(1);
  }
  w.u32(0x06054b50)
    .u16(0)
    .u16(0)
    .u16(Math.min(list.length, 0xffff))
    .u16(Math.min(list.length, 0xffff))
    .u32(Math.min(size, FOUR))
    .u32(Math.min(start, FOUR))
    .u16(0);
  return w.bytes;
}

/** How long the zip will be, so a browser can show how far a download has got. */
export function zipLength(entries: readonly ZipEntry[]): number {
  const list = named(entries);
  const offsets: number[] = [];
  let at = 0;
  for (const one of list) {
    offsets.push(at);
    at += 30 + one.name.length + one.entry.bytes;
  }
  return at + ending(list, offsets, at).length;
}

/** The zip itself. Each file is opened only when the one before it has been sent. */
export function zipStream(entries: readonly ZipEntry[]): ReadableStream<Uint8Array> {
  const list = named(entries);
  const offsets: number[] = [];
  let next = 0;
  let at = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (reader) {
        const { done, value } = await reader.read();
        if (!done) return controller.enqueue(value);
        reader = undefined;
      }
      const one = list[next++];
      if (!one) {
        controller.enqueue(ending(list, offsets, at));
        return controller.close();
      }
      offsets.push(at);
      const head = localHeader(one);
      at += head.length + one.entry.bytes;
      controller.enqueue(head);
      reader = (await one.entry.body()).getReader();
    },
    cancel() {
      void reader?.cancel();
    },
  });
}
