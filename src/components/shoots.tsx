/**
 * The pieces every photo-shoot screen shares: a new shoot, recording what a photographer was paid, sending a
 * delivery to Studio, and the list of a company's shoots.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useShortcut } from "@ui-sdk/react/shortcuts";
import { Unzip, UnzipInflate } from "fflate";
import { ArrowLeft, ArrowRight, Camera, ImageUp, Plus } from "lucide-react";
import { type ReactNode, type SubmitEvent, useId, useRef, useState } from "react";

import type { PayMethod, ShootKind } from "~/db/schema.ts";
import { dateInput, money } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import {
  EXPENSE_KINDS,
  MAX_PHOTO_BYTES,
  PAY_METHODS,
  photoName,
  SHOOT_KINDS,
  SHOOT_STATUS,
  shootKind,
} from "~/lib/shoots.ts";
import { addExpense, createShoot, type listShoots } from "~/server/shoots.ts";

import { CompanyPicker } from "./create.tsx";
import { Block } from "./site.tsx";
import {
  Amount,
  Button,
  cx,
  DayPick,
  Empty,
  Field,
  FilePick,
  Input,
  Leaving,
  Modal,
  Pick,
  Tag,
  Textarea,
  toast,
  useAct,
} from "./ui.tsx";

export type ShootRow = Awaited<ReturnType<typeof listShoots>>[number];

/** Dollars as typed, to cents. Empty or unreadable is nothing. */
export const centsOf = (typed: string): number => {
  const value = Number(typed.replaceAll(/[$,\s]/g, ""));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
};
export const dollarsOf = (cents: number) => (cents ? String(cents / 100) : "");

export { DayPick } from "./ui.tsx";

/** A day in words: "Jan 14, 2027". */
export const dayWords = (day: string | null | undefined) =>
  day
    ? new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "";

export const today = () => dateInput(Date.now());

export const StatusTag = ({ status }: { status: string }) => {
  const one = SHOOT_STATUS.find((s) => s.value === status);
  return <Tag tone={one?.tone ?? "gray"}>{one?.label ?? status}</Tag>;
};

/** A photo of a shoot as Studio's own screens read it. */
export const photoSrc = (id: string, size: 480 | 1600 | "original") => `/api/shoots/photo/${id}/${size}`;

// ── A new shoot ──────────────────────────────────────────────────────────────────────────────────────────────────

export function NewShoot({
  companyId,
  onClose,
  onMade,
}: {
  companyId?: string | undefined;
  onClose: () => void;
  onMade: (id: string) => void;
}) {
  const form = useId();
  const photographers = useQuery(load.photographers);
  const [company, setCompany] = useState<string | null>(companyId ?? null);
  const [photographer, setPhotographer] = useState<string | null>(null);
  const [kind, setKind] = useState<ShootKind>("site");
  const [day, setDay] = useState<string | null>(null);
  // A new shoot starts at its kind's standard figures. One you have typed over is left alone when the kind changes.
  const [fee, setFee] = useState(() => standard("site").fee);
  const [price, setPrice] = useState(() => standard("site").price);
  const pickKind = (next: ShootKind) => {
    const before = standard(kind);
    const after = standard(next);
    if (fee === before.fee) setFee(after.fee);
    if (price === before.price) setPrice(after.price);
    setKind(next);
  };
  const make = useAct(
    () =>
      createShoot({
        data: {
          companyId: company,
          photographerId: photographer,
          kind,
          day,
          status: photographer && day ? "booked" : "planned",
          feeCents: centsOf(fee),
          priceCents: centsOf(price),
        },
      }),
    {
      done: "Shoot added",
      after: ({ id }) => {
        onClose();
        onMade(id);
      },
    },
  );
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    e.stopPropagation();
    make.mutate(undefined);
  };
  const working = (photographers.data ?? []).filter((p) => p.standing !== "stopped");
  return (
    <Modal
      open
      onClose={onClose}
      title="New photo shoot"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" type="submit" form={form} busy={make.isPending} disabled={!company}>
            Add
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        <Field label="Company" error={make.problem("companyId")}>
          <CompanyPicker value={company} onPick={setCompany} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kind" error={make.problem("kind")}>
            <Pick
              plain
              label="Kind"
              value={kind}
              options={SHOOT_KINDS}
              onPick={(next) => pickKind(next as ShootKind)}
            />
          </Field>
          <Field label="Day" error={make.problem("day")}>
            <DayPick label="Day" value={day} onPick={setDay} />
          </Field>
        </div>
        <Field
          label="Photographer"
          hint={working.length ? "Leave empty until one is booked." : "Add photographers under Photographers first."}
          error={make.problem("photographerId")}
        >
          <Pick
            plain
            label="Photographer"
            value={photographer}
            options={working.map((p) => ({ value: p.id, label: p.name }))}
            onPick={setPhotographer}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="You pay the photographer"
            hint="The usual fee for this kind. Change it to what you agreed."
            error={make.problem("feeCents")}
          >
            <Amount placeholder="$350" value={fee} onChange={setFee} />
          </Field>
          <Field
            label="The client pays you"
            hint="The standard price. Leave empty when the shoot is included."
            error={make.problem("priceCents")}
          >
            <Amount placeholder="$495" value={price} onChange={setPrice} />
          </Field>
        </div>
        {shootKind(kind).covers && (
          <p className="text-sm text-muted">The client gets: {shootKind(kind).covers.toLowerCase()}</p>
        )}
      </form>
    </Modal>
  );
}

/** A kind's standard figures as the money boxes hold them: whole dollars, or empty where there is none. */
const standard = (kind: ShootKind) => {
  const { feeCents, priceCents } = shootKind(kind);
  return { fee: feeCents ? dollarsOf(feeCents) : "", price: priceCents ? dollarsOf(priceCents) : "" };
};

// ── Recording a payment ──────────────────────────────────────────────────────────────────────────────────────────

export interface PayFor {
  shootId?: string | null;
  photographerId?: string | null;
  companyId?: string | null;
  payee?: string;
  cents?: number;
  method?: PayMethod | null;
  kind?: (typeof EXPENSE_KINDS)[number]["value"];
}

/** One payment out, with what proves it. Used for a photographer on a shoot and for any other cost under Money. */
export function PayModal({ start, onClose }: { start: PayFor; onClose: () => void }) {
  const form = useId();
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState(start.kind ?? (start.shootId || start.photographerId ? "photography" : "software"));
  const [payee, setPayee] = useState(start.payee ?? "");
  const [amount, setAmount] = useState(dollarsOf(start.cents ?? 0));
  const [date, setDate] = useState<string | null>(today());
  const [method, setMethod] = useState<PayMethod>(start.method ?? "venmo");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const save = useAct(
    async () => {
      const made = await addExpense({
        data: {
          date: date ?? today(),
          cents: centsOf(amount),
          kind,
          payee: payee.trim(),
          method,
          reference: reference || null,
          note: note || null,
          photographerId: start.photographerId ?? null,
          shootId: start.shootId ?? null,
          companyId: start.companyId ?? null,
        },
      });
      const receipt = file;
      if (receipt) await sendReceipt(made.id, receipt);
      return made;
    },
    { done: "Payment recorded", after: onClose },
  );
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    e.stopPropagation();
    save.mutate(undefined);
  };
  const proof =
    method === "cash"
      ? "Cash leaves no record of its own. Have them sign a receipt with the date and amount, and attach a photo of it."
      : method === "venmo" || method === "zelle" || method === "paypal"
        ? "The payment's reference from the app, or a screenshot of it."
        : "A cheque number, an invoice number, or whatever finds this payment again.";
  return (
    <Modal
      open
      onClose={onClose}
      title="Record a payment"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look="primary"
            type="submit"
            form={form}
            busy={save.isPending}
            disabled={!payee.trim() || centsOf(amount) <= 0}
          >
            Record
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paid to" error={save.problem("payee")}>
            <Input required value={payee} onChange={(e) => setPayee(e.target.value)} />
          </Field>
          <Field label="Amount" error={save.problem("cents")}>
            <Amount required value={amount} onChange={setAmount} />
          </Field>
          <Field label="Day paid" error={save.problem("date")}>
            <DayPick past label="Day paid" value={date} onPick={setDate} />
          </Field>
          <Field label="How" error={save.problem("method")}>
            <Pick plain label="How" value={method} options={PAY_METHODS} onPick={(v) => setMethod(v as PayMethod)} />
          </Field>
        </div>
        {!start.shootId && (
          <Field label="What for" error={save.problem("kind")}>
            <Pick
              plain
              label="What for"
              value={kind}
              options={EXPENSE_KINDS}
              onPick={(v) => setKind(v as typeof kind)}
            />
          </Field>
        )}
        <Field label="Reference" hint={proof} error={save.problem("reference")}>
          <Input value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Receipt" hint="A photo or a PDF, 15 MB at most. It can be added later too.">
          <FilePick
            label="Choose file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf"
            maxMb={15}
            value={file}
            onPick={setFile}
          />
        </Field>
        <Field label="Note" error={save.problem("note")}>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

/** Sends a receipt as the body of one request. The server reads what kind of file it is from the header. */
export async function sendReceipt(expenseId: string, file: File): Promise<void> {
  const res = await fetch(`/api/expenses/${expenseId}/receipt?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "content-type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!res.ok) throw new Error((await res.text()) || "The receipt could not be saved.");
}

// ── Sending a delivery ───────────────────────────────────────────────────────────────────────────────────────────

export interface Delivery {
  /** Photos found so far. A zip is read as it goes, so this grows while it is being sent. */
  found: number;
  sent: number;
  /** Photos that were already in the shoot. */
  again: number;
  /** Files that are not finished photos: raw files, videos, sidecars. Counted, not sent. */
  skipped: number;
  failed: { name: string; why: string }[];
  running: boolean;
}

/** The files a Mac adds to every folder and zip. They are not part of a delivery and are not worth mentioning. */
const hidden = (path: string) => path.includes("__MACOSX/") || (path.split(/[\\/]/).pop() ?? "").startsWith(".");

const START: Delivery = { found: 0, sent: 0, again: 0, skipped: 0, failed: [], running: true };

async function sendOne(shootId: string, file: File): Promise<"sent" | "again"> {
  if (file.size > MAX_PHOTO_BYTES) throw new Error("It is larger than 90 MB.");
  const res = await fetch(`/api/shoots/${shootId}/photos?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    body: file,
  });
  if (!res.ok) throw new Error((await res.text()) || "It could not be saved.");
  return ((await res.json()) as { again: boolean }).again ? "again" : "sent";
}

/**
 * Sends a photographer's delivery to a shoot: loose photos, a folder, or a zip, in any mix. A zip is opened here
 * in the browser and its photos sent one by one as they are read, so even a large one never sits whole in memory.
 * Three photos travel at a time. A photo that fails is named and the rest carry on.
 */
export async function deliver(shootId: string, files: File[], tell: (now: Delivery) => void): Promise<Delivery> {
  const state: Delivery = { ...START, failed: [] };
  const say = () => tell({ ...state, failed: [...state.failed] });
  const send = async (file: File) => {
    try {
      if ((await sendOne(shootId, file)) === "again") state.again += 1;
      else state.sent += 1;
    } catch (error) {
      state.failed.push({ name: file.name, why: error instanceof Error ? error.message : "It could not be sent." });
    }
    say();
  };
  const three = async (batch: File[]) => {
    const waiting = [...batch];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) await send(next);
      }),
    );
  };

  const loose: File[] = [];
  const zips: File[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) zips.push(file);
    else if (photoName(file.name)) loose.push(file);
    else if (!hidden(file.name)) state.skipped += 1;
  }
  state.found = loose.length;
  say();
  await three(loose);

  for (const zip of zips) {
    const ready: File[] = [];
    const unzip = new Unzip();
    unzip.register(UnzipInflate);
    unzip.onfile = (entry) => {
      // A folder is listed as a name ending in a slash; it is not a file.
      if (entry.name.endsWith("/")) return;
      const name = photoName(entry.name);
      if (!name) {
        if (!hidden(entry.name)) state.skipped += 1;
        return;
      }
      const parts: BlobPart[] = [];
      entry.ondata = (error, data, final) => {
        if (error) {
          state.failed.push({ name, why: "It could not be read from the zip." });
          return;
        }
        parts.push(data as unknown as BlobPart);
        if (final) {
          state.found += 1;
          ready.push(new File(parts, name));
        }
      };
      entry.start();
    };
    try {
      const reader = zip.stream().getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        unzip.push(value);
        // Whatever this piece completed is sent before the next piece is read, which is what keeps memory small.
        if (ready.length) await three(ready.splice(0));
      }
      unzip.push(new Uint8Array(0), true);
      if (ready.length) await three(ready.splice(0));
    } catch {
      state.failed.push({ name: zip.name, why: "The zip could not be read. Unzip it and send the folder instead." });
    }
    say();
  }
  state.running = false;
  say();
  return state;
}

/** Every file in what was dropped, folders opened all the way down. */
async function dropped(items: DataTransferItemList): Promise<File[]> {
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      out.push(await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail)));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      // A folder is read a hundred entries at a time until it answers with none.
      const batch = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail));
      if (!batch.length) return;
      for (const one of batch) await walk(one);
    }
  };
  const entries = [...items].map((item) => item.webkitGetAsEntry()).filter((entry) => entry !== null);
  for (const entry of entries) await walk(entry);
  return out;
}

/** Where a delivery is dropped. It says how far it has got, and names what did not arrive. */
export function DeliveryBox({ shootId, empty }: { shootId: string; empty: boolean }) {
  const queries = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [now, setNow] = useState<Delivery>();
  const start = async (files: File[]) => {
    if (!files.length || now?.running) return;
    let last = 0;
    const done = await deliver(shootId, files, (state) => {
      setNow(state);
      // The grid fills in as photos land, a few at a time.
      if (state.sent - last >= 6) {
        last = state.sent;
        void queries.invalidateQueries({ queryKey: ["shoots"] });
      }
    });
    await queries.invalidateQueries({ queryKey: ["shoots"] });
    toast(
      done.failed.length
        ? `${done.sent} photos added, ${done.failed.length} did not arrive`
        : `${done.sent} ${done.sent === 1 ? "photo" : "photos"} added`,
      done.failed.length > 0,
    );
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void dropped(e.dataTransfer.items).then(start);
      }}
      className={cx(
        "rounded-xl border border-dashed px-4 text-sm",
        empty ? "py-10 text-center" : "flex flex-wrap items-center justify-between gap-3 py-3",
        over ? "border-accent bg-accent/5" : "border-line-2",
      )}
    >
      <input
        ref={input}
        type="file"
        multiple
        accept="image/*,.zip,.heic,.heif"
        className="hidden"
        onChange={(e) => {
          void start([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {now?.running ? (
        <output className="block text-ink-2">
          Sending: {now.sent + now.again + now.failed.length} of {now.found} photos
          {now.again > 0 && `, ${now.again} already here`}
          {now.failed.length > 0 && `, ${now.failed.length} did not arrive`}. Keep this page open.
        </output>
      ) : (
        <>
          <div className={empty ? "mx-auto max-w-md" : "min-w-0"}>
            {empty && <ImageUp className="mx-auto mb-3 size-7 text-muted" />}
            <p className={cx("text-ink-2", empty && "leading-relaxed")}>
              {empty
                ? "Drop the photographer's delivery here: a zip, a folder, or the photos themselves. Every file is kept exactly as it was sent."
                : "Drop more photos, a folder or a zip here."}
            </p>
            {now && !now.running && (now.failed.length > 0 || now.skipped > 0 || now.again > 0) && (
              <div className={cx("mt-2 text-xs leading-relaxed text-muted", empty && "text-left")}>
                {now.again > 0 && <p>{now.again} were already in this shoot and were not added twice.</p>}
                {now.skipped > 0 && (
                  <p>{now.skipped} files were not finished photos (raw files, videos) and were left.</p>
                )}
                {now.failed.map((one) => (
                  <p key={one.name} className="text-red-fg">
                    {one.name}: {one.why}
                  </p>
                ))}
              </div>
            )}
          </div>
          <Button
            look={empty ? "primary" : "plain"}
            icon={<Plus />}
            className={empty ? "mt-4" : ""}
            onClick={() => input.current?.click()}
          >
            Choose files
          </Button>
        </>
      )}
    </div>
  );
}

// ── A list of shoots ─────────────────────────────────────────────────────────────────────────────────────────────

export function ShootCards({ rows, showCompany }: { rows: ShootRow[]; showCompany?: boolean }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((s) => (
        <li key={s.id}>
          <Link
            to="/app/shoots/$id"
            params={{ id: s.id }}
            className="flex gap-3 rounded-xl p-2.5 shadow-card hover:bg-hover"
          >
            <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken text-muted">
              {s.coverId ? (
                <img src={photoSrc(s.coverId, 480)} alt="" loading="lazy" className="size-full object-cover" />
              ) : (
                <Camera className="size-5" />
              )}
            </span>
            <span className="min-w-0 flex-1 py-0.5">
              <span className="block truncate font-medium">{s.title}</span>
              <span className="mt-0.5 block truncate text-xs text-muted">
                {[showCompany && s.companyName, s.photographerName ?? "No photographer yet", dayWords(s.day)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <StatusTag status={s.status} />
                {s.photos > 0 && (
                  <span className="text-xs text-muted">
                    {s.photos} photos
                    {s.used > 0 ? `, ${s.used} on the site` : s.picked > 0 ? `, ${s.picked} picked` : ""}
                  </span>
                )}
                {s.feeCents > 0 && s.paid < s.feeCents && s.status !== "cancelled" && (
                  <Tag tone="amber">Owes {money(s.feeCents - s.paid)}</Tag>
                )}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A company's shoots, on its own page. */
export function ShootsTab({ companyId, onOpen }: { companyId: string; onOpen: (id: string) => void }) {
  const q = useQuery(load.companyShoots(companyId));
  const [adding, setAdding] = useState(false);
  return (
    <Block
      title="Photo shoots"
      action={
        <Button icon={<Plus />} onClick={() => setAdding(true)}>
          New shoot
        </Button>
      }
    >
      {!q.data ? null : q.data.length === 0 ? (
        <Empty icon={<Camera />} title="No shoots yet">
          Book a photographer for this business and their photos are kept here: for the site, and for the client to
          download.
        </Empty>
      ) : (
        <ShootCards rows={q.data} />
      )}
      <Leaving>{adding && <NewShoot companyId={companyId} onClose={() => setAdding(false)} onMade={onOpen} />}</Leaving>
    </Block>
  );
}

/** The window an element is drawn in. Keys meant for a window are tied to it, since the page's own keys rest while one is open. */
export const windowOf = (inside: Element | null) => inside?.closest<HTMLElement>('[role="dialog"]') ?? null;

/**
 * One photo, large, in a window. The arrow keys and the two arrow buttons move through the list it came from.
 * `facts` is the line under it (where it is in the list, its size), `actions` go beside the arrows, and `aside` is a
 * column of controls next to the photo on a wide screen.
 */
export function PhotoLook({
  name,
  alt,
  src,
  dim,
  facts,
  actions,
  aside,
  onClose,
  onStep,
  children,
}: {
  name: string;
  alt: string;
  src: string;
  dim?: boolean;
  facts: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  onClose: () => void;
  onStep: (by: number) => void;
  children?: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const layer = () => windowOf(frame.current);
  useShortcut("arrowright", () => onStep(1), { layer, description: "Next photo" });
  useShortcut("arrowleft", () => onStep(-1), { layer, description: "Photo before" });
  const picture = (
    <div ref={frame} className="grid min-h-[40vh] place-items-center rounded-lg bg-sunken">
      <img
        key={src}
        src={src}
        alt={alt}
        className={cx("max-h-[72vh] max-w-full object-contain", dim && "opacity-50")}
      />
    </div>
  );
  return (
    <Modal
      open
      wide="full"
      onClose={onClose}
      title={name}
      footer={
        <>
          <span className="mr-auto text-xs text-muted">{facts}</span>
          <Button look="ghost" aria-label="Previous photo" icon={<ArrowLeft />} onClick={() => onStep(-1)} />
          <Button look="ghost" aria-label="Next photo" icon={<ArrowRight />} onClick={() => onStep(1)} />
          {actions}
        </>
      }
    >
      {aside ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          {picture}
          <div className="space-y-3">{aside}</div>
        </div>
      ) : (
        picture
      )}
      {children}
    </Modal>
  );
}
