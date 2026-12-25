import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useState } from "react";

import { AddPhotos, Frame, needsSignIn, PhotoWords, Pic } from "~/components/content.tsx";
import { Writer } from "~/components/editor.tsx";
import { type Entry, EntryActions, Preview, useDraft, useEntry } from "~/components/entry.tsx";
import {
  Button,
  cx,
  DatePick,
  Empty,
  Field,
  Input,
  Loading,
  problemText,
  Segmented,
  Textarea,
} from "~/components/ui.tsx";
import { summaryOf } from "~/lib/doc.ts";
import { dateInput, fromDateInput } from "~/lib/format.ts";

export const Route = createFileRoute("/portal/$token_/event/$id")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  component: EventPage,
});

function EventPage() {
  const { token, id } = Route.useParams();
  const q = useEntry(token, "event", id);
  // After an earlier version is brought back the editor starts again from what was saved.
  const [round, setRound] = useState(0);
  if (q.isError) {
    if (needsSignIn(q.error)) {
      window.location.replace(`/portal/${token}/content`);
      return <Loading />;
    }
    return <Empty title="This event is not available">{problemText(q.error)}</Empty>;
  }
  if (!q.data) return <Loading />;
  return (
    <EventEditor
      key={`${id}:${round}`}
      token={token}
      entry={q.data}
      onRestored={() => void q.refetch().then(() => setRound((n) => n + 1))}
    />
  );
}

/** A day is kept as it is written, "2027-08-27", and the calendar works in moments: midday of that day, both ways. */
const day = (value: string | null | undefined) => fromDateInput(value ?? "");

function EventEditor({ token, entry, onRestored }: { token: string; entry: Entry; onRestored: () => void }) {
  const event = entry as Extract<Entry, { startsOn: string | null }>;
  const editor = useDraft(token, "event", entry.id, {
    title: entry.title,
    summary: entry.summary,
    doc: entry.doc,
    cover: entry.cover,
    startsOn: event.startsOn,
    endsOn: event.endsOn,
    time: event.time,
    place: event.place,
    address: event.address,
    link: event.link,
    linkLabel: event.linkLabel,
  });
  const { draft, change } = editor;
  const [view, setView] = useState<"write" | "preview">("write");
  const backwards = !!draft.startsOn && !!draft.endsOn && draft.endsOn < draft.startsOn;
  return (
    <Frame
      token={token}
      wide
      back={{ to: "/portal/$token/content", label: "Events" }}
      title={draft.title || "New event"}
      me={entry.me}
      actions={<EntryActions token={token} kind="event" entry={entry} editor={editor} onRestored={onRestored} />}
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
              placeholder="Name of the event"
              value={draft.title}
              maxLength={140}
              onChange={(e) => change({ title: e.target.value })}
              className="w-full bg-transparent font-serif text-3xl leading-tight outline-none placeholder:text-muted/70"
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Day">
                <DatePick
                  plain
                  label="Day"
                  value={day(draft.startsOn)}
                  onPick={(next) => change({ startsOn: next ? dateInput(next) : null })}
                />
              </Field>
              <Field label="Ends (if more than one day)">
                <DatePick
                  plain
                  label="Ends"
                  value={day(draft.endsOn)}
                  onPick={(next) => change({ endsOn: next ? dateInput(next) : null })}
                />
              </Field>
            </div>
            {backwards && <p className="-mt-2 text-sm text-red-fg">The day it ends is before the day it starts.</p>}
            <Field label="Time" hint="In your own words. Leave empty for one that lasts all day.">
              <Input
                value={draft.time ?? ""}
                maxLength={80}
                placeholder="6pm to 8pm"
                onChange={(e) => change({ time: e.target.value })}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Where">
                <Input
                  value={draft.place ?? ""}
                  maxLength={140}
                  placeholder="The school gym"
                  onChange={(e) => change({ place: e.target.value })}
                />
              </Field>
              <Field label="Address">
                <Input
                  value={draft.address ?? ""}
                  maxLength={200}
                  placeholder="350 East K Street, Benicia"
                  onChange={(e) => change({ address: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Sign-up or tickets link" hint="The page people go to. Leave empty if there is none.">
                <Input
                  value={draft.link ?? ""}
                  maxLength={500}
                  inputMode="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="https://"
                  onChange={(e) => change({ link: e.target.value })}
                />
              </Field>
              <Field label="Words on the link button" hint="Left empty, your site chooses them.">
                <Input
                  value={draft.linkLabel ?? ""}
                  maxLength={40}
                  placeholder="Get tickets"
                  onChange={(e) => change({ linkLabel: e.target.value })}
                />
              </Field>
            </div>
          </section>
          <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <h2 className="mb-3 font-semibold">About the event (optional)</h2>
            <Writer
              doc={entry.doc}
              token={token}
              placeholder="What is it, who is it for, what should people bring?"
              onChange={(doc) => change({ doc })}
            />
          </section>
          <section className="space-y-5 rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <h2 className="font-semibold">In the list of events</h2>
            <Field
              label="Summary"
              hint="One or two sentences shown in the list of events and on Google. Left empty, the opening of what you wrote above is used."
            >
              <Textarea
                rows={2}
                maxLength={300}
                value={draft.summary}
                placeholder={summaryOf(draft.doc)}
                onChange={(e) => change({ summary: e.target.value })}
              />
            </Field>
            <div>
              <p className="mb-1.5 text-sm font-medium text-ink-2">Main photo</p>
              {draft.cover ? (
                <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
                  <div className="relative">
                    <Pic picture={draft.cover} sizes="12rem" className="aspect-[4/3] w-full rounded-lg object-cover" />
                    <Button
                      aria-label="Remove the main photo"
                      icon={<X />}
                      className="absolute top-1.5 right-1.5"
                      onClick={() => change({ cover: null })}
                    />
                  </div>
                  <PhotoWords picture={draft.cover} onChange={(cover) => change({ cover })} />
                </div>
              ) : (
                <AddPhotos token={token} label="Add a main photo" onAdd={(cover) => change({ cover })} />
              )}
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                Shown at the top of the event's page and beside it in the list. A wide photo works best.
              </p>
            </div>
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
