import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Camera,
  Check,
  ChevronLeft,
  Download,
  Globe,
  ImageIcon,
  Paperclip,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";

import { CompanyPicker } from "~/components/create.tsx";
import { Top } from "~/components/shell.tsx";
import {
  centsOf,
  DayPick,
  dayWords,
  DeliveryBox,
  dollarsOf,
  PayModal,
  photoSrc,
  sendReceipt,
  StatusTag,
} from "~/components/shoots.tsx";
import { Block, copy } from "~/components/site.tsx";
import {
  Button,
  ButtonLink,
  Confirm,
  cx,
  Editable,
  Failed,
  Field,
  Input,
  Leaving,
  Loading,
  Modal,
  Pick,
  Segmented,
  Tag,
  Textarea,
  Toggle,
  useAct,
} from "~/components/ui.tsx";
import type { ShootKind, ShootStatus } from "~/db/schema.ts";
import { money } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { PAY_METHODS, SHOOT_KINDS, SHOOT_STATUS } from "~/lib/shoots.ts";
import {
  chargeShoot,
  type getShoot,
  markPhotos,
  removeExpense,
  removePhotos,
  removeShoot,
  shareShoot,
  updateShoot,
} from "~/server/shoots.ts";

export const Route = createFileRoute("/app/shoots/$id")({ component: ShootPage });

type Shoot = Awaited<ReturnType<typeof getShoot>>;
type Photo = Shoot["photos"][number];

const SHOW = [
  { value: "all", label: "All" },
  { value: "pick", label: "Picked" },
  { value: "open", label: "Undecided" },
  { value: "skip", label: "Set aside" },
  { value: "site", label: "On the site" },
] as const;
type Show = (typeof SHOW)[number]["value"];

const shown = (photo: Photo, show: Show) =>
  show === "all" ? true : show === "site" ? !!photo.siteFile : show === "open" ? !photo.pick : photo.pick === show;

function ShootPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const q = useQuery(load.shoot(id));
  const photographers = useQuery(load.photographers);
  const [show, setShow] = useState<Show>("all");
  const [looking, setLooking] = useState<string>();
  const [paying, setPaying] = useState(false);
  const [removing, setRemoving] = useState(false);
  const save = useAct((values: Parameters<typeof updateShoot>[0]["data"]["values"]) =>
    updateShoot({ data: { id, values } }),
  );
  const mark = useAct((input: { ids: string[]; pick: "pick" | "skip" | null }) => markPhotos({ data: input }));
  const share = useAct((on: boolean) => shareShoot({ data: { id, on } }), {
    done: (_out) => "Saved",
  });
  const charge = useAct((agreed: boolean) => chargeShoot({ data: { id, agreed } }), { done: "Quote made" });
  const gone = useAct(() => removeShoot({ data: { id } }), {
    done: "Shoot removed",
    after: () => void navigate({ to: "/app/shoots" }),
  });
  const unpay = useAct((expenseId: string) => removeExpense({ data: { id: expenseId } }), { done: "Payment removed" });
  const [unpaying, setUnpaying] = useState<{ id: string; words: string } | null>(null);
  const attach = useAct((input: { id: string; file: File }) => sendReceipt(input.id, input.file), {
    done: "Receipt attached",
  });

  if (q.isError) return <Failed error={q.error} />;
  if (!q.data) return <Loading />;
  const s = q.data;
  const { shoot } = s;
  const list = s.photos.filter((photo) => shown(photo, show));
  const at = list.findIndex((photo) => photo.id === looking);
  const owed = Math.max(shoot.feeCents - s.paid, 0);
  const album = s.company?.token ? `${window.location.origin}/portal/${s.company.token}/photos` : null;
  const command = s.site?.slug ?? s.company?.slug;
  const text = (key: "time" | "place" | "brief" | "notes") => (value: string) => save.mutate({ [key]: value || null });

  return (
    <>
      <Top
        icon={<Camera />}
        trail={
          <Link to="/app/shoots" aria-label="All shoots" className="-ml-1 rounded-md p-1 text-muted hover:bg-hover">
            <ChevronLeft className="size-4" />
          </Link>
        }
        title={<Editable label="Title" value={shoot.title} onSave={(title) => title && save.mutate({ title })} />}
      >
        <StatusTag status={shoot.status} />
        {s.photos.length > 0 && (
          <ButtonLink href={`/api/shoots/${id}.zip`} icon={<Download />}>
            Download all
          </ButtonLink>
        )}
        <Button look="ghost" aria-label="Remove this shoot" icon={<Trash2 />} onClick={() => setRemoving(true)} />
      </Top>
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_22rem] lg:overflow-hidden">
        <div className="min-w-0 p-4 md:p-5 lg:overflow-y-auto">
          <DeliveryBox shootId={id} empty={s.photos.length === 0} />
          {s.photos.length > 0 && (
            <>
              <div className="mt-4 mb-3 space-y-2">
                <div className="-mx-1 overflow-x-auto px-1">
                  <Segmented
                    label="Which photos"
                    value={show}
                    onPick={setShow}
                    options={SHOW.map((one) => ({
                      value: one.value,
                      label: `${one.label} ${s.photos.filter((photo) => shown(photo, one.value)).length}`,
                    }))}
                  />
                </div>
                <p className="text-xs text-muted">
                  Star the ones the site should use. Set aside any the builder should never be shown.
                </p>
              </div>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {list.map((photo) => (
                  <li key={photo.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => setLooking(photo.id)}
                      className="block aspect-[4/3] w-full overflow-hidden rounded-lg bg-sunken"
                      aria-label={`Open ${photo.name}`}
                    >
                      <img
                        src={photoSrc(photo.id, 480)}
                        alt={photo.shows ?? ""}
                        loading="lazy"
                        className={cx("size-full object-cover", photo.pick === "skip" && "opacity-35 grayscale")}
                      />
                    </button>
                    <span className="pointer-events-none absolute top-1.5 left-1.5 flex gap-1">
                      {photo.siteFile && <Tag tone="green">On the site</Tag>}
                    </span>
                    <span
                      className={cx(
                        "absolute top-1.5 right-1.5 flex gap-1 transition-opacity",
                        !photo.pick && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
                      )}
                    >
                      <PickButton photo={photo} what="pick" onMark={mark.mutate} />
                      <PickButton photo={photo} what="skip" onMark={mark.mutate} />
                    </span>
                  </li>
                ))}
              </ul>
              {list.length === 0 && <p className="py-8 text-center text-sm text-muted">None.</p>}
            </>
          )}
        </div>

        <aside className="border-line lg:overflow-y-auto lg:border-l">
          <Block title="The shoot">
            <div className="space-y-3">
              <Field label="Company">
                <CompanyPicker value={shoot.companyId} onPick={(companyId) => save.mutate({ companyId })} />
              </Field>
              <Field label="Photographer">
                <Pick
                  plain
                  label="Photographer"
                  value={shoot.photographerId}
                  options={(photographers.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
                  onPick={(photographerId) => save.mutate({ photographerId })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kind">
                  <Pick
                    plain
                    label="Kind"
                    value={shoot.kind}
                    options={SHOOT_KINDS}
                    onPick={(kind) => save.mutate({ kind: kind as ShootKind })}
                  />
                </Field>
                <Field label="Status">
                  <Pick
                    plain
                    label="Status"
                    value={shoot.status}
                    options={SHOOT_STATUS}
                    onPick={(status) => save.mutate({ status: status as ShootStatus })}
                  />
                </Field>
                <Field label="Day">
                  <DayPick label="Day" value={shoot.day} onPick={(day) => save.mutate({ day })} />
                </Field>
                <Field label="Time">
                  <Input
                    key={shoot.time}
                    defaultValue={shoot.time ?? ""}
                    placeholder="10 am"
                    onBlur={(e) => text("time")(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Where">
                <Input
                  key={shoot.place}
                  defaultValue={shoot.place ?? ""}
                  onBlur={(e) => text("place")(e.target.value)}
                />
              </Field>
              <Field
                label="Shot list"
                hint="What to photograph, written for the photographer. The site builder reads it too."
              >
                <Textarea
                  key={shoot.brief}
                  rows={5}
                  defaultValue={shoot.brief ?? ""}
                  onBlur={(e) => text("brief")(e.target.value)}
                />
              </Field>
              {shoot.brief && (
                <Button onClick={() => copy(shoot.brief ?? "", "Shot list copied")}>Copy the shot list</Button>
              )}
            </div>
          </Block>

          <Block
            title="Money"
            action={
              <Button icon={<Plus />} onClick={() => setPaying(true)}>
                Record a payment
              </Button>
            }
          >
            <div className="grid grid-cols-2 gap-3">
              <Field label="You pay">
                <Input
                  key={shoot.feeCents}
                  inputMode="decimal"
                  defaultValue={dollarsOf(shoot.feeCents)}
                  onBlur={(e) => save.mutate({ feeCents: centsOf(e.target.value) })}
                />
              </Field>
              <Field label="Client pays">
                <Input
                  key={shoot.priceCents}
                  inputMode="decimal"
                  defaultValue={dollarsOf(shoot.priceCents)}
                  disabled={!!s.quote}
                  onBlur={(e) => save.mutate({ priceCents: centsOf(e.target.value) })}
                />
              </Field>
            </div>
            <p className="mt-2 text-xs text-muted">
              {shoot.priceCents > 0 && shoot.feeCents > 0
                ? `You keep ${money(shoot.priceCents - shoot.feeCents)} of this shoot. `
                : ""}
              {shoot.feeCents > 0 &&
                (owed > 0 ? `${money(owed)} still owed to the photographer.` : "The photographer is paid in full.")}
            </p>
            {s.payments.length > 0 && (
              <ul className="mt-3 divide-y divide-line rounded-lg text-sm shadow-card">
                {s.payments.map((line) => (
                  <li key={line.id} className="flex items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium tabular-nums">{money(line.cents)}</span>
                      <span className="block truncate text-xs text-muted">
                        {dayWords(line.date)} · {PAY_METHODS.find((m) => m.value === line.method)?.label}
                        {line.reference ? ` · ${line.reference}` : ""}
                      </span>
                    </span>
                    {line.receiptName ? (
                      <ButtonLink href={`/api/expenses/${line.id}/receipt`} newTab icon={<Paperclip />}>
                        Receipt
                      </ButtonLink>
                    ) : (
                      <label className="cursor-pointer rounded-md px-1.5 py-1 text-xs text-amber-fg hover:bg-hover">
                        Add receipt
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) attach.mutate({ id: line.id, file });
                          }}
                        />
                      </label>
                    )}
                    <Button
                      look="ghost"
                      aria-label="Remove this payment"
                      icon={<Trash2 />}
                      onClick={() =>
                        setUnpaying({ id: line.id, words: `${money(line.cents)} on ${dayWords(line.date)}` })
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 border-t border-line pt-3 text-sm">
              {s.quote ? (
                <p className="text-ink-2">
                  The client's charge is on a quote ({s.quote.status}).{" "}
                  {shoot.companyId && (
                    <Link
                      to="/app/companies/$id"
                      params={{ id: shoot.companyId }}
                      search={{ tab: "billing" }}
                      className="font-medium underline"
                    >
                      Open billing
                    </Link>
                  )}
                </p>
              ) : shoot.priceCents > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <Button busy={charge.isPending} onClick={() => charge.mutate(true)}>
                    They agreed: make the quote
                  </Button>
                  <Button busy={charge.isPending} onClick={() => charge.mutate(false)}>
                    Ask on their page
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted">Set what the client pays to bill it like any other extra work.</p>
              )}
            </div>
          </Block>

          <Block title="Rights">
            <Field
              label="Photographer signed the photos over"
              hint="The home page promises the client owns their photos, so each shoot needs the photographer's signed release. Keep the paper yourself."
            >
              <DayPick
                past
                label="Signed over"
                value={shoot.releasedOn}
                onPick={(releasedOn) => save.mutate({ releasedOn })}
              />
            </Field>
            {!shoot.releasedOn && s.photos.length > 0 && (
              <p className="mt-2 rounded-lg bg-amber-bg px-3 py-2 text-xs text-amber-fg">
                No release recorded. A site build will not take these photos until there is one.
              </p>
            )}
            {shoot.photographerId && shoot.companyId ? (
              <div className="mt-3">
                <ButtonLink href={`/api/shoots/${id}/release.pdf`} icon={<Download />}>
                  Release to sign
                </ButtonLink>
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted">
                Choose the photographer and the client to print the release for this shoot.
              </p>
            )}
          </Block>

          <Block
            title="Client's album"
            action={
              <Toggle
                label="Share the album with the client"
                on={!!shoot.sharedAt}
                disabled={!shoot.companyId || share.isPending}
                onChange={(on) => share.mutate(on)}
              />
            }
          >
            <p className="text-sm leading-relaxed text-ink-2">
              {shoot.sharedAt
                ? "On their private page they can look through every photo and download any of them, or all at once, exactly as delivered."
                : "Off. Switch it on when the photos are ready for the client to see and download."}
            </p>
            {shoot.sharedAt && album && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => copy(album, "Album link copied")}>Copy the album link</Button>
                <ButtonLink href={album} newTab>
                  Open it
                </ButtonLink>
              </div>
            )}
          </Block>

          <Block title="On the site">
            <p className="text-sm leading-relaxed text-ink-2">
              {s.used > 0 ? `${s.used} of these photos are on the site.` : "None of these photos are on the site yet."}{" "}
              A build looks at every photo you have not set aside, uses your starred ones first, and reports back here
              which it used. To swap one, star the photo you want and set aside the one you do not, then build again.
            </p>
            {command && (
              <div className="mt-3">
                <p className="mb-1 text-xs font-medium text-ink-2">In the sites repository</p>
                <button
                  type="button"
                  onClick={() => copy(`bun run site shoot ${command}`, "Command copied")}
                  className="block w-full truncate rounded-lg bg-sunken px-3 py-2 text-left font-mono text-xs"
                >
                  bun run site shoot {command}
                </button>
              </div>
            )}
            {s.site && (
              <Link
                to="/app/sites/$id"
                params={{ id: s.site.id }}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
              >
                <Globe className="size-4" />
                Open the site
              </Link>
            )}
          </Block>

          <Block title="Notes">
            <Textarea
              key={shoot.notes}
              rows={4}
              defaultValue={shoot.notes ?? ""}
              onBlur={(e) => text("notes")(e.target.value)}
            />
          </Block>
        </aside>
      </div>

      <Leaving>
        {at >= 0 && (
          <Look
            photo={list[at]!}
            cover={shoot.coverId === list[at]!.id}
            place={`${at + 1} of ${list.length}`}
            onClose={() => setLooking(undefined)}
            onStep={(by) => setLooking(list[(at + by + list.length) % list.length]!.id)}
            onMark={mark.mutate}
            onCover={() => save.mutate({ coverId: list[at]!.id })}
            onGone={() => setLooking(list[at + 1]?.id ?? list[at - 1]?.id)}
          />
        )}
      </Leaving>
      <Leaving>
        {paying && (
          <PayModal
            onClose={() => setPaying(false)}
            start={{
              shootId: id,
              photographerId: shoot.photographerId,
              companyId: shoot.companyId,
              payee: s.photographer?.name ?? "",
              cents: owed,
              method: s.photographer?.payBy ?? null,
              kind: "photography",
            }}
          />
        )}
      </Leaving>
      <Confirm
        open={!!unpaying}
        onClose={() => setUnpaying(null)}
        title="Remove this payment?"
        text={`The record of ${unpaying?.words ?? "this payment"} and its receipt are deleted, and it leaves this year's costs. Remove it only if the payment was never made or was entered twice.`}
        action="Remove"
        onConfirm={() => unpaying && unpay.mutate(unpaying.id)}
      />
      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        title="Remove this shoot?"
        text={`Its ${s.photos.length} photos are deleted for good, here and from the client's album. Photos already on the site stay on the site, and what you paid stays under Money. This cannot be undone.`}
        action="Remove"
        onConfirm={() => gone.mutate(undefined)}
      />
    </>
  );
}

function PickButton({
  photo,
  what,
  onMark,
}: {
  photo: Photo;
  what: "pick" | "skip";
  onMark: (input: { ids: string[]; pick: "pick" | "skip" | null }) => void;
}) {
  const on = photo.pick === what;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={what === "pick" ? "Use this on the site" : "Set this aside"}
      onClick={() => onMark({ ids: [photo.id], pick: on ? null : what })}
      className={cx(
        "grid size-7 place-items-center rounded-full shadow-card [&_svg]:size-3.5",
        on
          ? what === "pick"
            ? "bg-accent text-on-accent"
            : "bg-ink text-raised"
          : "bg-raised/90 text-ink-2 hover:bg-raised",
      )}
    >
      {what === "pick" ? <Star fill={on ? "currentColor" : "none"} /> : <Ban />}
    </button>
  );
}

/** One photo, large. Arrow keys move through the list, S stars it and X sets it aside. */
function Look({
  photo,
  cover,
  place,
  onClose,
  onStep,
  onMark,
  onCover,
  onGone,
}: {
  photo: Photo;
  cover: boolean;
  place: string;
  onClose: () => void;
  onStep: (by: number) => void;
  onMark: (input: { ids: string[]; pick: "pick" | "skip" | null }) => void;
  onCover: () => void;
  onGone: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const words = useAct((shows: string) => markPhotos({ data: { ids: [photo.id], shows } }));
  const remove = useAct(() => removePhotos({ data: { ids: [photo.id] } }), { done: "Photo deleted", after: onGone });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === "ArrowRight") onStep(1);
      else if (e.key === "ArrowLeft") onStep(-1);
      else if (e.key === "s") onMark({ ids: [photo.id], pick: photo.pick === "pick" ? null : "pick" });
      else if (e.key === "x") onMark({ ids: [photo.id], pick: photo.pick === "skip" ? null : "skip" });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <Modal
      open
      wide="full"
      onClose={onClose}
      title={photo.name}
      footer={
        <>
          <span className="mr-auto text-xs text-muted">
            {place} · {photo.width} × {photo.height} · {(photo.bytes / 1_048_576).toFixed(1)} MB
          </span>
          <Button look="ghost" aria-label="Previous photo" icon={<ArrowLeft />} onClick={() => onStep(-1)} />
          <Button look="ghost" aria-label="Next photo" icon={<ArrowRight />} onClick={() => onStep(1)} />
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="grid min-h-[40vh] place-items-center rounded-lg bg-sunken">
          <img
            key={photo.id}
            src={photoSrc(photo.id, 1600)}
            alt={photo.shows ?? photo.name}
            className={cx("max-h-[70vh] max-w-full object-contain", photo.pick === "skip" && "opacity-50")}
          />
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              look={photo.pick === "pick" ? "primary" : "plain"}
              icon={<Star />}
              onClick={() => onMark({ ids: [photo.id], pick: photo.pick === "pick" ? null : "pick" })}
            >
              {photo.pick === "pick" ? "Picked" : "Use on the site"}
            </Button>
            <Button
              icon={photo.pick === "skip" ? <Check /> : <Ban />}
              onClick={() => onMark({ ids: [photo.id], pick: photo.pick === "skip" ? null : "skip" })}
            >
              {photo.pick === "skip" ? "Set aside" : "Set aside"}
            </Button>
          </div>
          {photo.siteFile && (
            <p className="rounded-lg bg-green-bg px-3 py-2 text-xs text-green-fg">On the site as {photo.siteFile}</p>
          )}
          <Field label="What it shows" hint="A sentence. The builder writes one for each photo it uses; yours is kept.">
            <Textarea
              key={`${photo.id}${photo.shows ?? ""}`}
              rows={3}
              defaultValue={photo.shows ?? ""}
              onBlur={(e) => e.target.value !== (photo.shows ?? "") && words.mutate(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={photoSrc(photo.id, "original")} icon={<Download />}>
              Original
            </ButtonLink>
            <Button icon={<ImageIcon />} disabled={cover} onClick={onCover}>
              {cover ? "Is the cover" : "Make it the cover"}
            </Button>
            <Button look="danger" icon={<Trash2 />} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </div>
          <p className="text-xs text-muted">Keys: arrows to move, S to star, X to set aside.</p>
        </div>
      </div>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this photo?"
        text="The file is deleted for good, here and from the client's album. To keep it but never use it, set it aside instead."
        action="Delete"
        onConfirm={() => remove.mutate(undefined)}
      />
    </Modal>
  );
}
