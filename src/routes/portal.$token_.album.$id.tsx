import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { createFileRoute } from "@tanstack/react-router";
import { GripVertical, Star, Trash2 } from "lucide-react";
import { useState } from "react";

import { AddPhotos, Frame, needsSignIn, PhotoWords, Pic } from "~/components/content.tsx";
import { Writer } from "~/components/editor.tsx";
import { type Entry, EntryActions, Preview, useDraft, useEntry } from "~/components/entry.tsx";
import { Button, cx, Empty, Field, Input, Loading, problemText, Segmented, Textarea } from "~/components/ui.tsx";
import type { Picture } from "~/db/schema.ts";

export const Route = createFileRoute("/portal/$token_/album/$id")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  component: AlbumPage,
});

function AlbumPage() {
  const { token, id } = Route.useParams();
  const q = useEntry(token, "album", id);
  const [round, setRound] = useState(0);
  if (q.isError) {
    if (needsSignIn(q.error)) {
      window.location.replace(`/portal/${token}/content`);
      return <Loading />;
    }
    return <Empty title="This album is not available">{problemText(q.error)}</Empty>;
  }
  if (!q.data) return <Loading />;
  return (
    <AlbumEditor
      key={`${id}:${round}`}
      token={token}
      entry={q.data}
      onRestored={() => void q.refetch().then(() => setRound((n) => n + 1))}
    />
  );
}

function Photo({
  picture,
  cover,
  onChange,
  onCover,
  onRemove,
}: {
  picture: Picture;
  cover: boolean;
  onChange: (next: Picture) => void;
  onCover: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: picture.id });
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
      }}
      className={cx(
        "rounded-xl bg-raised p-2 shadow-card",
        isDragging && "relative z-10 opacity-80 ring-2 ring-accent",
      )}
    >
      {/* The photo itself can be dragged too; the handle is what a keyboard uses. */}
      <div
        className="relative cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] active:cursor-grabbing"
        {...listeners}
      >
        <Pic
          picture={picture}
          sizes="20rem"
          className="pointer-events-none aspect-[4/3] w-full rounded-lg object-cover select-none"
        />
        <button
          type="button"
          aria-label="Move this photo. Press space, then the arrow keys"
          className="absolute top-1.5 left-1.5 grid size-8 cursor-grab touch-none place-items-center rounded-lg bg-raised/95 text-ink-2 shadow-btn active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
        <div className="absolute top-1.5 right-1.5 flex gap-1">
          <Button
            aria-label={cover ? "This is the album's main photo" : "Make this the album's main photo"}
            icon={<Star className={cx(cover && "fill-current text-amber-fg")} />}
            onClick={onCover}
          />
          <Button aria-label="Remove this photo" icon={<Trash2 />} onClick={onRemove} />
        </div>
      </div>
      <div className="mt-2">
        <PhotoWords picture={picture} onChange={onChange} />
      </div>
    </li>
  );
}

function AlbumEditor({ token, entry, onRestored }: { token: string; entry: Entry; onRestored: () => void }) {
  const album = entry as Extract<Entry, { photos: Picture[] }>;
  const editor = useDraft(token, "album", entry.id, {
    title: entry.title,
    summary: entry.summary,
    doc: entry.doc,
    cover: entry.cover,
    town: album.town,
    year: album.year,
    kind: album.kind,
    photos: album.photos,
  });
  const { draft, change } = editor;
  const photos = draft.photos ?? [];
  const [view, setView] = useState<"write" | "preview">("write");
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // On a phone a photo is picked up by holding it for a moment, so a swipe still scrolls the page.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const moved = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = photos.findIndex((p) => p.id === active.id);
    const to = photos.findIndex((p) => p.id === over.id);
    if (from >= 0 && to >= 0) change({ photos: arrayMove(photos, from, to) });
  };
  const coverId = draft.cover?.id ?? photos[0]?.id;
  const undescribed = photos.filter((p) => !p.alt.trim()).length;
  return (
    <Frame
      token={token}
      wide
      back={{ to: "/portal/$token/content", label: "Photos" }}
      title={draft.title || "New album"}
      me={entry.me}
      actions={<EntryActions token={token} kind="album" entry={entry} editor={editor} onRestored={onRestored} />}
    >
      <div className="mx-auto max-w-[92rem] px-4 py-4 xl:hidden">
        <Segmented
          label="View"
          value={view}
          options={[
            { value: "write", label: "Edit" },
            { value: "preview", label: "Preview" },
          ]}
          onPick={setView}
        />
      </div>
      <div className="mx-auto grid max-w-[92rem] gap-6 px-4 pb-16 xl:grid-cols-[minmax(0,46rem)_minmax(0,1fr)] xl:pt-6">
        <main className={cx("min-w-0 space-y-5", view === "preview" && "hidden xl:block")}>
          <section className="space-y-5 rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <input
              aria-label="Title"
              placeholder="Album title"
              value={draft.title}
              maxLength={140}
              onChange={(event) => change({ title: event.target.value })}
              className="w-full bg-transparent font-serif text-3xl leading-tight outline-none placeholder:text-muted/70"
            />
            <Field label="Summary" hint="One or two sentences shown with the album in the list.">
              <Textarea
                rows={2}
                maxLength={300}
                value={draft.summary}
                onChange={(event) => change({ summary: event.target.value })}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Type of work">
                <Input
                  value={draft.kind ?? ""}
                  maxLength={80}
                  placeholder="Kitchen remodel"
                  onChange={(event) => change({ kind: event.target.value })}
                />
              </Field>
              <Field label="Town">
                <Input
                  value={draft.town ?? ""}
                  maxLength={80}
                  onChange={(event) => change({ town: event.target.value })}
                />
              </Field>
              <Field label="Year">
                <Input
                  value={draft.year ?? ""}
                  maxLength={20}
                  inputMode="numeric"
                  onChange={(event) => change({ year: event.target.value })}
                />
              </Field>
            </div>
            <p className="-mt-2 text-xs text-muted">
              All three are optional. Fill in what applies and it is shown with the album.
            </p>
          </section>
          <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="font-semibold">
                Photos <span className="font-normal text-muted">{photos.length || ""}</span>
              </h2>
              {undescribed > 0 && (
                <p className="text-sm text-muted">
                  {undescribed === 1 ? "1 photo has" : `${undescribed} photos have`} no description yet
                </p>
              )}
            </div>
            <AddPhotos
              token={token}
              many
              label="Add photos"
              onAdd={(picture) => change({ photos: [...(editorPhotos(editor) ?? []), picture] })}
            />
            {photos.length > 0 && (
              <>
                <p className="mt-4 mb-2 text-xs leading-relaxed text-muted">
                  Drag a photo to change the order (on a phone, hold it for a moment first). The star marks the photo
                  shown for the album in the list. A few words on what each photo shows help Google find it, and are
                  read to people who cannot see it.
                </p>
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={moved}>
                  <SortableContext items={photos.map((p) => p.id)} strategy={rectSortingStrategy}>
                    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-2">
                      {photos.map((picture) => (
                        <Photo
                          key={picture.id}
                          picture={picture}
                          cover={picture.id === coverId}
                          onChange={(next) =>
                            change({
                              photos: photos.map((p) => (p.id === next.id ? next : p)),
                              ...(draft.cover?.id === next.id ? { cover: next } : {}),
                            })
                          }
                          onCover={() => change({ cover: picture })}
                          onRemove={() =>
                            change({
                              photos: photos.filter((p) => p.id !== picture.id),
                              ...(draft.cover?.id === picture.id ? { cover: null } : {}),
                            })
                          }
                        />
                      ))}
                    </ul>
                  </SortableContext>
                </DndContext>
              </>
            )}
          </section>
          <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <h2 className="mb-3 font-semibold">The story (optional)</h2>
            <Writer
              doc={entry.doc}
              token={token}
              photos={false}
              placeholder="What was the job, what did the client want, how did it turn out?"
              onChange={(doc) => change({ doc })}
            />
          </section>
        </main>
        <aside
          className={cx(
            "min-w-0 xl:sticky xl:top-20 xl:block xl:h-[calc(100dvh-6.5rem)]",
            view === "write" && "hidden",
          )}
        >
          <Preview url={entry.preview} saved={editor.saved} className="h-full" />
        </aside>
      </div>
    </Frame>
  );
}

/** The photos as they are this instant: several uploads finish one after another, each adding to the last. */
const editorPhotos = (editor: ReturnType<typeof useDraft>) => editor.latest().photos;
