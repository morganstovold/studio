import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useState } from "react";

import { AddPhotos, Frame, needsSignIn, PhotoWords, Pic } from "~/components/content.tsx";
import { Writer } from "~/components/editor.tsx";
import { type Entry, EntryActions, Preview, useDraft, useEntry } from "~/components/entry.tsx";
import { Button, cx, Empty, Field, Input, Loading, problemText, Segmented, Textarea } from "~/components/ui.tsx";
import { summaryOf } from "~/lib/doc.ts";

export const Route = createFileRoute("/portal/$token_/post/$id")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  component: PostPage,
});

function PostPage() {
  const { token, id } = Route.useParams();
  const q = useEntry(token, "post", id);
  // After an earlier version is brought back the editor starts again from what was saved.
  const [round, setRound] = useState(0);
  if (q.isError) {
    if (needsSignIn(q.error)) {
      window.location.replace(`/portal/${token}/content`);
      return <Loading />;
    }
    return <Empty title="This post is not available">{problemText(q.error)}</Empty>;
  }
  if (!q.data) return <Loading />;
  return (
    <PostEditor
      key={`${id}:${round}`}
      token={token}
      entry={q.data}
      onRestored={() => void q.refetch().then(() => setRound((n) => n + 1))}
    />
  );
}

function PostEditor({ token, entry, onRestored }: { token: string; entry: Entry; onRestored: () => void }) {
  const editor = useDraft(token, "post", entry.id, {
    title: entry.title,
    summary: entry.summary,
    doc: entry.doc,
    cover: entry.cover,
    author: "author" in entry ? entry.author : null,
  });
  const { draft, change } = editor;
  const [view, setView] = useState<"write" | "preview">("write");
  return (
    <Frame
      token={token}
      wide
      back={{ to: "/portal/$token/content", label: "Posts" }}
      title={draft.title || "New post"}
      me={entry.me}
      actions={<EntryActions token={token} kind="post" entry={entry} editor={editor} onRestored={onRestored} />}
    >
      <div className="mx-auto max-w-[92rem] px-4 py-4 xl:hidden">
        <Segmented
          label="View"
          value={view}
          options={[
            { value: "write", label: "Write" },
            { value: "preview", label: "Preview" },
          ]}
          onPick={setView}
        />
      </div>
      <div className="mx-auto grid max-w-[92rem] gap-6 px-4 pb-16 xl:grid-cols-[minmax(0,46rem)_minmax(0,1fr)] xl:pt-6">
        <main className={cx("min-w-0 space-y-5", view === "preview" && "hidden xl:block")}>
          <section className="rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <input
              aria-label="Title"
              placeholder="Title"
              value={draft.title}
              maxLength={140}
              onChange={(event) => change({ title: event.target.value })}
              className="w-full bg-transparent font-serif text-3xl leading-tight outline-none placeholder:text-muted/70"
            />
            <div className="mt-5">
              <Writer
                doc={entry.doc}
                token={token}
                placeholder="Write your post here. Use the Photo button to add pictures between paragraphs."
                onChange={(doc) => change({ doc })}
              />
            </div>
          </section>
          <section className="space-y-5 rounded-2xl bg-raised p-5 shadow-card sm:p-7">
            <h2 className="font-semibold">About this post</h2>
            <Field
              label="Summary"
              hint="One or two sentences shown in the list of posts and on Google. Left empty, the opening of the post is used."
            >
              <Textarea
                rows={2}
                maxLength={300}
                value={draft.summary}
                placeholder={summaryOf(draft.doc)}
                onChange={(event) => change({ summary: event.target.value })}
              />
            </Field>
            <Field label="Written by" hint="Shown with the post. Leave empty to show no name.">
              <Input
                value={draft.author ?? ""}
                maxLength={80}
                onChange={(event) => change({ author: event.target.value })}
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
                Shown at the top of the post and beside it in the list. A wide photo works best.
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
