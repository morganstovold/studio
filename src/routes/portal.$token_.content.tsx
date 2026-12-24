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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ExternalLink, FileText, Images, Plus, Upload, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";

import { Frame, needsSignIn, Pic, SignIn, StateTag } from "~/components/content.tsx";
import {
  Avatar,
  Button,
  Confirm,
  cx,
  Empty,
  Field,
  Input,
  Loading,
  Modal,
  problemText,
  Segmented,
  Tag,
  useAct,
} from "~/components/ui.tsx";
import type { Picture } from "~/db/schema.ts";
import { namesIn } from "~/lib/bring.ts";
import { ago } from "~/lib/format.ts";
import {
  bringEntry,
  bringPicture,
  getContent,
  newEntry,
  orderAlbums,
  removeMember,
  setMember,
} from "~/server/content.ts";
import { getPortal } from "~/server/portal.ts";

const TABS = ["posts", "albums", "people", "activity"] as const;

export const Route = createFileRoute("/portal/$token_/content")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  validateSearch: z.object({ tab: z.enum(TABS).optional().catch(undefined) }),
  component: ContentPage,
});

type Content = Awaited<ReturnType<typeof getContent>>;

function ContentPage() {
  const { token } = Route.useParams();
  const { tab: asked } = Route.useSearch();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["content", token], queryFn: () => getContent({ data: { token } }), retry: false });
  // Once sign-in is needed the card stays up until the page itself loads: a reload of the query in between (asking
  // for a code causes one) must not take the card away and lose what was typed into it.
  const [locked, setLocked] = useState(false);
  const needs = q.isError && needsSignIn(q.error);
  if (needs && !locked) setLocked(true);
  if (q.data && locked) setLocked(false);
  // Whose page this is, for the sign-in card. It answers before anyone has signed in.
  const page = useQuery({
    queryKey: ["portal", token],
    queryFn: () => getPortal({ data: { token } }),
    enabled: locked || needs,
    staleTime: Infinity,
  });
  if (!q.data && (locked || needs))
    return page.data ? <SignIn token={token} name={page.data.name} studio={page.data.studio} /> : <Loading />;
  if (q.isError) return <Empty title="This page is not available">{problemText(q.error)}</Empty>;
  if (!q.data) return <Loading />;
  const c = q.data;
  const tabs = [
    ...(c.site?.posts ? [{ value: "posts" as const, label: "Posts" }] : []),
    ...(c.site?.albums ? [{ value: "albums" as const, label: "Photos" }] : []),
    { value: "people" as const, label: "People" },
    { value: "activity" as const, label: "Activity" },
  ];
  const tab = tabs.some((one) => one.value === asked) ? asked! : tabs[0]!.value;
  return (
    <Frame token={token} back={{ to: "/portal/$token", label: "Your page" }} title={c.company} me={c.me}>
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Segmented
          label="Section"
          value={tab}
          options={tabs}
          onPick={(next) => void navigate({ to: ".", search: { tab: next }, replace: true })}
        />
        <div className="mt-5">
          {!c.site && tab !== "people" && tab !== "activity" && (
            <Empty title="Your site has no blog or gallery yet">Ask us to add one and it will show up here.</Empty>
          )}
          {tab === "posts" && c.site?.posts && <Posts token={token} c={c} />}
          {tab === "albums" && c.site?.albums && <Albums token={token} c={c} />}
          {tab === "people" && <People token={token} c={c} />}
          {tab === "activity" && <Activity c={c} />}
        </div>
        {c.me.role === "studio" && c.site && (tab === "posts" || tab === "albums") && <BringIn token={token} c={c} />}
      </main>
    </Frame>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => (
  <li className="border-b border-line last:border-0">{children}</li>
);

function Posts({ token, c }: { token: string; c: Content }) {
  const navigate = useNavigate();
  const create = useAct(() => newEntry({ data: { token, kind: "post" } }), {
    after: ({ id }) => void navigate({ to: "/portal/$token/post/$id", params: { token, id } }),
  });
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {c.posts.length ? "Newest changes first. A draft is only seen here until you publish it." : ""}
        </p>
        <Button look="primary" icon={<Plus />} busy={create.isPending} onClick={() => create.mutate(undefined)}>
          New post
        </Button>
      </div>
      {c.posts.length === 0 ? (
        <Empty icon={<FileText />} title="No posts yet">
          Write your first one. Nothing appears on your site until you choose Publish.
        </Empty>
      ) : (
        <ul className="rounded-2xl bg-raised shadow-card">
          {c.posts.map((post) => (
            <Row key={post.id}>
              <Link
                to="/portal/$token/post/$id"
                params={{ token, id: post.id }}
                className="flex items-center gap-4 px-4 py-3.5 hover:bg-hover"
              >
                {post.cover ? (
                  <Pic picture={post.cover} sizes="5rem" className="size-14 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-sunken text-muted">
                    <FileText className="size-5" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{post.title || "Untitled"}</span>
                  <span className="mt-0.5 block truncate text-sm text-muted">
                    Edited {ago(post.updatedAt).replace(/^Just/, "just")}
                    {post.updatedBy ? ` by ${post.updatedBy}` : ""}
                  </span>
                  <span className="mt-1.5 block sm:hidden">
                    <StateTag state={post.state} />
                  </span>
                </span>
                <span className="hidden sm:block">
                  <StateTag state={post.state} />
                </span>
              </Link>
            </Row>
          ))}
        </ul>
      )}
    </section>
  );
}

function Albums({ token, c }: { token: string; c: Content }) {
  const navigate = useNavigate();
  const create = useAct(() => newEntry({ data: { token, kind: "album" } }), {
    after: ({ id }) => void navigate({ to: "/portal/$token/album/$id", params: { token, id } }),
  });
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">{c.albums.length ? "Each album is a page of photos on your site." : ""}</p>
        <Button look="primary" icon={<Plus />} busy={create.isPending} onClick={() => create.mutate(undefined)}>
          New album
        </Button>
      </div>
      {c.albums.length === 0 ? (
        <Empty icon={<Images />} title="No albums yet">
          An album is a set of photos with a title: a project, an event, a before and after.
        </Empty>
      ) : (
        <AlbumGrid token={token} albums={c.albums} />
      )}
      {c.site?.origin && (
        <p className="mt-4 text-sm text-muted">
          <a href={c.site.origin} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
            Open your site <ExternalLink className="size-3.5" />
          </a>
        </p>
      )}
    </section>
  );
}

type Album = Content["albums"][number];

/** The albums in the order the site shows them. Dragging one changes that order, on the site too. */
function AlbumGrid({ token, albums }: { token: string; albums: Album[] }) {
  const queries = useQueryClient();
  // The order on screen moves at once; the server's answer replaces it when it comes.
  const [moved, setMoved] = useState<string[] | null>(null);
  const shown = moved
    ? [...albums].sort((a, b) => (moved.indexOf(a.id) + 1 || 1e6) - (moved.indexOf(b.id) + 1 || 1e6))
    : albums;
  const save = useAct((ids: string[]) => orderAlbums({ data: { token, ids } }), {
    after: async () => {
      await queries.invalidateQueries({ queryKey: ["content", token] });
      setMoved(null);
    },
  });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const drop = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = shown.map((album) => album.id);
    const next = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    setMoved(next);
    save.mutate(next);
  };
  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
        <SortableContext items={shown.map((album) => album.id)} strategy={rectSortingStrategy}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shown.map((album) => (
              <AlbumCard key={album.id} token={token} album={album} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {albums.length > 1 && (
        <p className="mt-3 text-sm text-muted">Your site lists albums in this order. Drag one to move it.</p>
      )}
    </>
  );
}

function AlbumCard({ token, album }: { token: string; album: Album }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: album.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={cx(
        "touch-manipulation select-none [-webkit-touch-callout:none]",
        isDragging && "relative z-10 opacity-80",
      )}
      {...attributes}
      {...listeners}
      // The link inside is what a keyboard lands on; the card itself is only moved.
      role={undefined}
      tabIndex={-1}
    >
      <Link
        to="/portal/$token/album/$id"
        params={{ token, id: album.id }}
        draggable={false}
        className="block overflow-hidden rounded-2xl bg-raised shadow-card hover:brightness-[0.98]"
      >
        {album.cover ? (
          <Pic picture={album.cover} sizes="16rem" className="pointer-events-none aspect-[4/3] w-full object-cover" />
        ) : (
          <span className="grid aspect-[4/3] w-full place-items-center bg-sunken text-muted">
            <Images className="size-6" />
          </span>
        )}
        <span className="block p-3">
          <span className="block truncate font-medium">{album.title || "Untitled"}</span>
          <span className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm text-muted">
            {album.count} {album.count === 1 ? "photo" : "photos"}
            <StateTag state={album.state} />
          </span>
        </span>
      </Link>
    </li>
  );
}

const ROLE = {
  owner: "Owner: can do everything here, and add or remove people",
  editor: "Editor: writes posts and manages photos",
} as const;

function People({ token, c }: { token: string; c: Content }) {
  const mine = c.me.role === "owner" || c.me.role === "studio";
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "editor">("editor");
  const [leaving, setLeaving] = useState<Content["people"][number] | null>(null);
  const save = useAct(() => setMember({ data: { token, name, email, role } }), {
    done: `${name.split(" ")[0]} was added and sent an email`,
    after: () => {
      setAdding(false);
      setName("");
      setEmail("");
    },
  });
  const change = useAct((input: { name: string; email: string; role: "owner" | "editor" }) =>
    setMember({ data: { token, ...input } }),
  );
  const remove = useAct((personId: string) => removeMember({ data: { token, personId } }), { done: "Removed" });
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">Everyone who can sign in here. Each signs in with their own email address.</p>
        {mine && (
          <Button icon={<UserPlus />} onClick={() => setAdding(true)}>
            Add a person
          </Button>
        )}
      </div>
      <ul className="rounded-2xl bg-raised shadow-card">
        {c.people.map((person) => (
          <Row key={person.id}>
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Avatar name={person.name} round size={32} />
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate font-medium">
                  {person.name}
                  {person.id === c.me.personId && <span className="font-normal text-muted"> (you)</span>}
                </p>
                <p className="truncate text-sm text-muted">{person.email}</p>
              </div>
              {mine && person.email ? (
                <div className="flex w-full items-center justify-between gap-2 pl-11 sm:w-auto sm:pl-0">
                  <Segmented
                    label={`${person.name}'s role`}
                    value={person.role ?? "editor"}
                    options={[
                      { value: "editor", label: "Editor" },
                      { value: "owner", label: "Owner" },
                    ]}
                    onPick={(next) => change.mutate({ name: person.name, email: person.email!, role: next })}
                  />
                  <Button look="ghost" onClick={() => setLeaving(person)}>
                    Remove
                  </Button>
                </div>
              ) : (
                <Tag tone={person.role === "owner" ? "violet" : "gray"}>
                  {person.role === "owner" ? "Owner" : "Editor"}
                </Tag>
              )}
            </div>
          </Row>
        ))}
        {c.people.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-muted">Nobody has been added yet.</li>
        )}
      </ul>
      {!mine && <p className="mt-3 text-sm text-muted">Only an owner can add or remove people.</p>}
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a person"
        footer={
          <Button
            look="primary"
            busy={save.isPending}
            disabled={name.trim().length < 2 || !email.includes("@")}
            onClick={() => save.mutate(undefined)}
          >
            Add and email them
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label="Name">
            <Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
          </Field>
          <Field
            label="Email"
            hint="They sign in with this address. A code is emailed to it each time; there is no password."
          >
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" />
          </Field>
          <Field label="What they can do">
            <div className="space-y-2">
              {(["editor", "owner"] as const).map((one) => (
                <label
                  key={one}
                  className={cx(
                    "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm",
                    role === one ? "border-accent bg-accent/5" : "border-line-2",
                  )}
                >
                  <input
                    type="radio"
                    name="role"
                    className="mt-0.5"
                    checked={role === one}
                    onChange={() => setRole(one)}
                  />
                  {ROLE[one]}
                </label>
              ))}
            </div>
          </Field>
        </div>
      </Modal>
      <Confirm
        open={!!leaving}
        onClose={() => setLeaving(null)}
        title={`Remove ${leaving?.name ?? ""}?`}
        text="They are signed out everywhere and can no longer sign in. What they wrote stays."
        action="Remove"
        onConfirm={() => {
          if (leaving) remove.mutate(leaving.id);
          setLeaving(null);
        }}
      />
    </section>
  );
}

function Activity({ c }: { c: Content }) {
  if (c.activity.length === 0) return <Empty title="Nothing yet">What people do here is listed on this page.</Empty>;
  return (
    <section>
      <p className="mb-3 text-sm text-muted">Who did what, newest first.</p>
      <ul className="rounded-2xl bg-raised shadow-card">
        {c.activity.map((line) => (
          <Row key={line.id}>
            <div className="flex items-start gap-3 px-4 py-3 text-sm">
              <Avatar name={line.who} round size={24} />
              <p className="min-w-0 flex-1 leading-relaxed">
                <b className="font-medium">{line.who}</b> {line.what}
              </p>
              <time
                className="shrink-0 text-muted"
                dateTime={new Date(line.at).toISOString()}
                title={new Date(line.at).toLocaleString()}
              >
                {ago(line.at)}
              </time>
            </div>
          </Row>
        ))}
      </ul>
    </section>
  );
}

// ── Bringing in the old site's articles and projects. Shown to Studio's own person only. ─────────────────────────

interface OldPicture {
  id: string;
  width: number;
  height: number;
  widths: number[];
  alt?: string;
  caption?: string;
}
interface OldEntry {
  slug: string;
  title: string;
  summary?: string | null;
  body?: string | null;
  cover?: OldPicture | null;
  photos?: OldPicture[] | null;
  publishedAt: number;
  [more: string]: unknown;
}
interface OldContent {
  posts: OldEntry[];
  albums: OldEntry[];
}

/** Every picture the file describes, by its old name. A body names its pictures only by address, so its sizes are read from there. */
function picturesOf(file: OldContent): Map<string, OldPicture> {
  const all = new Map<string, OldPicture>();
  for (const entry of [...file.posts, ...file.albums]) {
    for (const one of [entry.cover, ...(entry.photos ?? [])]) if (one) all.set(one.id, one);
    for (const tag of (entry.body ?? "").match(/<img\b[^>]*>/gi) ?? []) {
      const id = namesIn(tag)[0];
      if (!id || all.has(id)) continue;
      const widths = [...tag.matchAll(/\/media\/[A-Za-z0-9_-]+\/(\d+)\.webp/g)].map((found) => Number(found[1]));
      const width = Number(/\swidth="(\d+)"/.exec(tag)?.[1]);
      const height = Number(/\sheight="(\d+)"/.exec(tag)?.[1]);
      if (widths.length && width && height) all.set(id, { id, width, height, widths: [...new Set(widths)] });
    }
  }
  return all;
}

function BringIn({ token, c }: { token: string; c: Content }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<OldContent | null>(null);
  const [problem, setProblem] = useState("");
  const [progress, setProgress] = useState<{ done: number; of: number; doing: string } | null>(null);
  const [result, setResult] = useState("");

  async function read(chosen: File | undefined) {
    setProblem("");
    setResult("");
    setFile(null);
    if (!chosen) return;
    try {
      const found = JSON.parse(await chosen.text()) as Partial<OldContent>;
      if (!Array.isArray(found.posts) && !Array.isArray(found.albums)) throw new Error("no lists");
      setFile({ posts: found.posts ?? [], albums: found.albums ?? [] });
    } catch {
      setProblem("That is not a site's content.json file.");
    }
  }

  async function run() {
    if (!file) return;
    setProblem("");
    const posts = c.site?.posts ? file.posts : [];
    const albums = c.site?.albums ? file.albums : [];
    const pictures = picturesOf({ posts, albums });
    const total = pictures.size + posts.length + albums.length;
    let done = 0;
    const kept: Record<string, Picture> = {};
    try {
      for (const picture of pictures.values()) {
        setProgress({ done, of: total, doing: `Copying the picture ${picture.id}` });
        kept[picture.id] = await bringPicture({ data: { token, picture } });
        done++;
      }
      let brought = 0;
      let here = 0;
      // Oldest first, so the newest ends up newest in every list that goes by when a thing was added.
      const entries = [
        ...posts.map((entry) => ({ kind: "post" as const, entry })),
        ...albums.map((entry) => ({ kind: "album" as const, entry })),
      ].toSorted((a, b) => a.entry.publishedAt - b.entry.publishedAt);
      for (const { kind, entry } of entries) {
        setProgress({ done, of: total, doing: `Bringing in ${entry.title}` });
        const mine = Object.fromEntries(
          [entry.cover?.id, ...(entry.photos ?? []).map((p) => p.id), ...namesIn(entry.body ?? "")]
            .filter((id): id is string => !!id && !!kept[id])
            .map((id) => [id, kept[id]!]),
        );
        const answer = await bringEntry({ data: { token, kind, entry: entry as never, kept: mine } });
        if (answer.brought) brought++;
        else here++;
        done++;
      }
      setResult(
        `${brought} brought in and put on the site${here ? `, ${here} already here and left as they were` : ""}.`,
      );
      setFile(null);
    } catch (error) {
      setProblem(`${problemText(error)} What was brought in before this is kept: run it again to finish.`);
    } finally {
      setProgress(null);
      void client.invalidateQueries({ queryKey: ["content", token] });
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-dashed border-line p-4">
      <h2 className="font-medium">Bring in the old site's articles and projects</h2>
      <p className="mt-1 text-sm text-muted">
        Only you see this. Choose the site's content.json file from its folder. Each article and project is added here
        with its pictures and its first date, and goes on the site straight away. Ones already here are left alone.
      </p>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label="The site's content.json file"
        onChange={(event) => void read(event.target.files?.[0])}
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button icon={<Upload />} disabled={!!progress} onClick={() => input.current?.click()}>
          Choose content.json
        </Button>
        {file && !progress && (
          <Button look="primary" onClick={() => void run()}>
            Bring in {c.site?.posts ? file.posts.length : 0} articles and {c.site?.albums ? file.albums.length : 0}{" "}
            projects
          </Button>
        )}
      </div>
      {progress && (
        <output className="mt-3 block" aria-live="polite">
          <progress className="w-full" value={progress.done} max={progress.of} />
          <p className="mt-1 text-sm text-muted">
            {progress.doing} ({progress.done} of {progress.of})
          </p>
        </output>
      )}
      {result && <p className="mt-3 text-sm">{result}</p>}
      {problem && <p className="mt-3 text-sm text-red-fg">{problem}</p>}
    </section>
  );
}
