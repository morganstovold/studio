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
import { CalendarDays, ExternalLink, FileText, HeartHandshake, Images, Plus, Upload, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";

import { Frame, needsSignIn, Pic, SignIn, StateTag } from "~/components/content.tsx";
import { SponsorEditor } from "~/components/sponsor.tsx";
import {
  Avatar,
  Button,
  Confirm,
  cx,
  Empty,
  Field,
  Input,
  Leaving,
  Loading,
  Modal,
  problemText,
  Segmented,
  Tag,
  useAct,
} from "~/components/ui.tsx";
import type { Picture } from "~/db/schema.ts";
import {
  bringPlan,
  OLD_KINDS,
  OLD_LISTS,
  type OldContent,
  type OldKind,
  oldContent,
  oldPictures,
} from "~/lib/bring.ts";
import { ago } from "~/lib/format.ts";
import {
  bringEntry,
  bringPicture,
  getContent,
  newEntry,
  orderAlbums,
  orderSponsors,
  removeMember,
  setMember,
} from "~/server/content.ts";
import { getPortal } from "~/server/portal.ts";

const TABS = ["posts", "albums", "events", "sponsors", "people", "activity"] as const;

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
    ...(c.site?.events ? [{ value: "events" as const, label: "Events" }] : []),
    ...(c.site?.sponsors ? [{ value: "sponsors" as const, label: "Sponsors" }] : []),
    { value: "people" as const, label: "People" },
    { value: "activity" as const, label: "Activity" },
  ];
  const tab = tabs.some((one) => one.value === asked) ? asked! : tabs[0]!.value;
  return (
    <Frame token={token} back={{ to: "/portal/$token", label: "Your page" }} title={c.company} me={c.me}>
      <main className="mx-auto max-w-3xl px-4 py-6">
        {/* A site with everything has six sections, which is more than a phone is wide: the row slides. */}
        <div className="-mx-4 overflow-x-auto px-4">
          <Segmented
            label="Section"
            value={tab}
            options={tabs}
            onPick={(next) => void navigate({ to: ".", search: { tab: next }, replace: true })}
          />
        </div>
        <div className="mt-5">
          {!c.site && tab !== "people" && tab !== "activity" && (
            <Empty title="Your site has no blog or gallery yet">Ask us to add one and it will show up here.</Empty>
          )}
          {tab === "posts" && c.site?.posts && <Posts token={token} c={c} />}
          {tab === "albums" && c.site?.albums && <Albums token={token} c={c} />}
          {tab === "events" && c.site?.events && <Events token={token} c={c} />}
          {tab === "sponsors" && c.site?.sponsors && <Sponsors token={token} c={c} />}
          {tab === "people" && <People token={token} c={c} />}
          {tab === "activity" && <Activity c={c} />}
        </div>
        {c.me.role === "studio" && c.site && tab !== "people" && tab !== "activity" && <BringIn token={token} c={c} />}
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

/** What a grid needs to be put in order by dragging: albums and sponsors both are. `keep` saves the new order. */
function useOrder<T extends { id: string }>(token: string, all: T[], keep: (ids: string[]) => Promise<unknown>) {
  const queries = useQueryClient();
  // The order on screen moves at once; the server's answer replaces it when it comes.
  const [moved, setMoved] = useState<string[] | null>(null);
  const shown = moved
    ? [...all].sort((a, b) => (moved.indexOf(a.id) + 1 || 1e6) - (moved.indexOf(b.id) + 1 || 1e6))
    : all;
  const save = useAct(keep, {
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
    const ids = shown.map((one) => one.id);
    const next = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    setMoved(next);
    save.mutate(next);
  };
  return { shown, sensors, drop };
}

/** The albums in the order the site shows them. Dragging one changes that order, on the site too. */
function AlbumGrid({ token, albums }: { token: string; albums: Album[] }) {
  const { shown, sensors, drop } = useOrder(token, albums, (ids) => orderAlbums({ data: { token, ids } }));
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

/** A calendar day as it is said: "Fri, Aug 27, 2027". Read at midday, so it is that day in every time zone. */
const dayText = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

type Event = Content["events"][number];

function Events({ token, c }: { token: string; c: Content }) {
  const navigate = useNavigate();
  const create = useAct(() => newEntry({ data: { token, kind: "event" } }), {
    after: ({ id }) => void navigate({ to: "/portal/$token/event/$id", params: { token, id } }),
  });
  const coming = c.events.filter((event) => !event.past);
  const past = c.events.filter((event) => event.past);
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {c.events.length ? "What is coming up, soonest first. A draft is only seen here until you publish it." : ""}
        </p>
        <Button look="primary" icon={<Plus />} busy={create.isPending} onClick={() => create.mutate(undefined)}>
          New event
        </Button>
      </div>
      {c.events.length === 0 ? (
        <Empty icon={<CalendarDays />} title="No events yet">
          Add the first one: a fundraiser, a class, an open house. Nothing appears on your site until you choose
          Publish.
        </Empty>
      ) : (
        <>
          {coming.length > 0 && <EventList token={token} events={coming} />}
          {past.length > 0 && (
            <>
              <h2 className={cx("mb-2 text-sm font-medium text-muted", coming.length > 0 && "mt-6")}>
                Already over, newest first
              </h2>
              <EventList token={token} events={past} />
            </>
          )}
        </>
      )}
    </section>
  );
}

function EventList({ token, events }: { token: string; events: Event[] }) {
  return (
    <ul className="rounded-2xl bg-raised shadow-card">
      {events.map((event) => (
        <Row key={event.id}>
          <Link
            to="/portal/$token/event/$id"
            params={{ token, id: event.id }}
            className="flex items-center gap-4 px-4 py-3.5 hover:bg-hover"
          >
            {event.cover ? (
              <Pic picture={event.cover} sizes="5rem" className="size-14 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-sunken text-muted">
                <CalendarDays className="size-5" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{event.title || "Untitled"}</span>
              <span className="mt-0.5 block truncate text-sm text-muted">
                {[
                  event.startsOn
                    ? `${dayText(event.startsOn)}${event.endsOn && event.endsOn !== event.startsOn ? ` to ${dayText(event.endsOn)}` : ""}`
                    : "No day yet",
                  event.time,
                  event.place,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="mt-1.5 block sm:hidden">
                <StateTag state={event.state} />
              </span>
            </span>
            <span className="hidden sm:block">
              <StateTag state={event.state} />
            </span>
          </Link>
        </Row>
      ))}
    </ul>
  );
}

type Sponsor = Content["sponsors"][number];

function Sponsors({ token, c }: { token: string; c: Content }) {
  // The one whose window is open: one of the list, or "new".
  const [editing, setEditing] = useState<Sponsor | "new" | null>(null);
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {c.sponsors.length ? "Everyone who backs you. A draft is only seen here until you put it on your site." : ""}
        </p>
        <Button look="primary" icon={<Plus />} onClick={() => setEditing("new")}>
          New sponsor
        </Button>
      </div>
      {c.sponsors.length === 0 ? (
        <Empty icon={<HeartHandshake />} title="No sponsors yet">
          Add each one with its name and, if you have it, its logo and website.
        </Empty>
      ) : (
        <SponsorGrid token={token} sponsors={c.sponsors} onOpen={setEditing} />
      )}
      <Leaving>
        {editing && (
          <SponsorEditor
            key={editing === "new" ? "new" : editing.id}
            token={token}
            sponsor={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
          />
        )}
      </Leaving>
    </section>
  );
}

/** The sponsors in the order the site lists them. Dragging one changes that order, on the site too. */
function SponsorGrid({
  token,
  sponsors,
  onOpen,
}: {
  token: string;
  sponsors: Sponsor[];
  onOpen: (sponsor: Sponsor) => void;
}) {
  const { shown, sensors, drop } = useOrder(token, sponsors, (ids) => orderSponsors({ data: { token, ids } }));
  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
        <SortableContext items={shown.map((sponsor) => sponsor.id)} strategy={rectSortingStrategy}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shown.map((sponsor) => (
              <SponsorCard key={sponsor.id} sponsor={sponsor} onOpen={() => onOpen(sponsor)} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {sponsors.length > 1 && (
        <p className="mt-3 text-sm text-muted">Your site lists sponsors in this order. Drag one to move it.</p>
      )}
    </>
  );
}

function SponsorCard({ sponsor, onOpen }: { sponsor: Sponsor; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: sponsor.id });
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
      // The button inside is what a keyboard lands on; the card itself is only moved.
      role={undefined}
      tabIndex={-1}
    >
      <button
        type="button"
        onClick={onOpen}
        className="block w-full overflow-hidden rounded-2xl bg-raised text-left shadow-card hover:brightness-[0.98]"
      >
        {sponsor.cover ? (
          // A logo is shown whole on white, as most are drawn for.
          <span className="grid aspect-[3/2] w-full place-items-center bg-white p-4">
            <Pic
              picture={sponsor.cover}
              sizes="16rem"
              className="pointer-events-none max-h-full w-auto object-contain"
            />
          </span>
        ) : (
          <span className="grid aspect-[3/2] w-full place-items-center bg-sunken text-muted">
            <HeartHandshake className="size-6" />
          </span>
        )}
        <span className="block p-3">
          <span className="block truncate font-medium">{sponsor.title || "Unnamed"}</span>
          <span className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm text-muted">
            <span className="truncate">{sponsor.tier ?? ""}</span>
            <StateTag state={sponsor.state} />
          </span>
        </span>
      </button>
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

// ── Bringing in the old site's articles, projects, events and sponsors. Shown to Studio's own person only. ───────

/** What each kind is called in this panel: one of them, several, and the page a site needs switched on to hold them. */
const BROUGHT = {
  post: { one: "article", many: "articles", page: "blog" },
  album: { one: "project", many: "projects", page: "gallery" },
  event: { one: "event", many: "events", page: "events page" },
  sponsor: { one: "sponsor", many: "sponsors", page: "sponsors page" },
} as const;
const counted = (count: number, kind: OldKind) => `${count} ${count === 1 ? BROUGHT[kind].one : BROUGHT[kind].many}`;
/** "3 articles, 2 events and 59 sponsors". */
const listed = (parts: string[]) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");

function BringIn({ token, c }: { token: string; c: Content }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<OldContent | null>(null);
  const [problem, setProblem] = useState("");
  const [progress, setProgress] = useState<{ done: number; of: number; doing: string } | null>(null);
  const [result, setResult] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const plan = file && bringPlan(file, c.site ?? {});
  const found = file ? OLD_KINDS.filter((kind) => file[OLD_LISTS[kind]].length) : [];

  async function read(chosen: File | undefined) {
    setProblem("");
    setResult([]);
    setFailed([]);
    setFile(null);
    if (!chosen) return;
    try {
      const content = oldContent(JSON.parse(await chosen.text()));
      if (!content) throw new Error("no lists");
      setFile(content);
    } catch {
      setProblem("That is not a site's content.json file.");
    }
  }

  async function run() {
    if (!plan) return;
    setProblem("");
    setFailed([]);
    const { entries, pictures } = plan;
    const total = pictures.size + entries.length;
    let done = 0;
    const kept: Record<string, Picture> = {};
    // One that fails is said and the rest go on: a picture that could not be copied holds back only what shows it.
    const lost = new Map<string, string>();
    const failures: string[] = [];
    const fail = (line: string) => {
      failures.push(line);
      setFailed([...failures]);
    };
    const tally = Object.fromEntries(OLD_KINDS.map((kind) => [kind, { brought: 0, here: 0, failed: 0 }])) as Record<
      OldKind,
      { brought: number; here: number; failed: number }
    >;
    try {
      for (const picture of pictures.values()) {
        setProgress({ done, of: total, doing: `Copying the picture ${picture.id}` });
        try {
          kept[picture.id] = await bringPicture({ data: { token, picture } });
        } catch (error) {
          lost.set(picture.id, problemText(error));
          fail(problemText(error));
        }
        done++;
      }
      for (const { kind, entry } of entries) {
        setProgress({ done, of: total, doing: `Bringing in the ${BROUGHT[kind].one} ${entry.title}` });
        const needs = oldPictures(entry);
        const without = needs.filter((id) => lost.has(id));
        try {
          if (without.length)
            throw new Error(`its picture ${without.join(", ")} could not be copied, so it was not brought in.`);
          const mine = Object.fromEntries(needs.filter((id) => !!kept[id]).map((id) => [id, kept[id]!]));
          const answer = await bringEntry({ data: { token, kind, entry, kept: mine } });
          if (answer.brought) tally[kind].brought++;
          else tally[kind].here++;
        } catch (error) {
          tally[kind].failed++;
          fail(`The ${BROUGHT[kind].one} ${entry.title}: ${problemText(error)}`);
        }
        done++;
      }
      setResult(
        OLD_KINDS.filter((kind) => entries.some((one) => one.kind === kind)).map((kind) => {
          const { brought, here, failed: not } = tally[kind];
          const many = BROUGHT[kind].many;
          return `${many[0]!.toUpperCase()}${many.slice(1)}: ${brought} brought in and put on the site${here ? `, ${here} already here and left as they were` : ""}${not ? `, ${not} not brought in` : ""}.`;
        }),
      );
      if (failures.length) setProblem("What was brought in is kept. Run it again to finish the ones listed here.");
      else setFile(null);
    } finally {
      setProgress(null);
      void client.invalidateQueries({ queryKey: ["content", token] });
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-dashed border-line p-4">
      <h2 className="font-medium">Bring in the old site's articles, projects, events and sponsors</h2>
      <p className="mt-1 text-sm text-muted">
        Only you see this. Choose the site's content.json file from its folder. Each article, project, event and sponsor
        is added here with its pictures and its first date, and goes on the site straight away. Ones already here are
        left alone.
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
        {plan && !progress && plan.entries.length > 0 && (
          <Button look="primary" onClick={() => void run()}>
            Bring in{" "}
            {listed(
              OLD_KINDS.map((kind) => plan.entries.filter((one) => one.kind === kind).length).flatMap((count, at) =>
                count ? counted(count, OLD_KINDS[at]!) : [],
              ),
            )}
          </Button>
        )}
      </div>
      {file && plan && !progress && (
        <div className="mt-3 text-sm">
          <p>
            {found.length
              ? `The file holds ${listed(found.map((kind) => counted(file[OLD_LISTS[kind]].length, kind)))}, with ${plan.pictures.size} ${plan.pictures.size === 1 ? "picture" : "pictures"} to copy for what will be brought in.`
              : "The file holds nothing to bring in."}
          </p>
          {plan.skipped.map(({ kind, count }) => (
            <p key={kind} className="mt-1 text-muted">
              This site has no {BROUGHT[kind].page} switched on, so the {counted(count, kind)} in the file will be
              skipped. Switch it on in the site's settings first.
            </p>
          ))}
        </div>
      )}
      {progress && (
        <output className="mt-3 block" aria-live="polite">
          <progress className="w-full" value={progress.done} max={progress.of} />
          <p className="mt-1 text-sm text-muted">
            {progress.doing} ({progress.done} of {progress.of})
          </p>
        </output>
      )}
      {result.map((line) => (
        <p key={line} className="mt-3 text-sm">
          {line}
        </p>
      ))}
      {failed.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-sm text-red-fg">
          {failed.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {problem && <p className="mt-3 text-sm text-red-fg">{problem}</p>}
    </section>
  );
}
