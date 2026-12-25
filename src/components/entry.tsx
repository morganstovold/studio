/**
 * What the post editor, the album manager and the event editor share: saving as you type, publishing, earlier versions, and the
 * preview drawn by the client's own site.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CalendarClock, Check, ExternalLink, History, Loader2, MoreHorizontal, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Draft } from "~/server/content.server.ts";
import {
  getEntry,
  getVersions,
  publishEntry,
  removeEntry,
  restoreVersion,
  saveEntry,
  unpublishEntry,
} from "~/server/content.ts";

import { StateTag } from "./content.tsx";
import {
  Button,
  Confirm,
  cx,
  Field,
  Input,
  Menu,
  MenuItem,
  MenuLine,
  Modal,
  problemText,
  toast,
  useAct,
} from "./ui.tsx";

type Kind = "post" | "album" | "event" | "sponsor";
/** The section of the content page each kind is listed in. */
const TAB = { post: "posts", album: "albums", event: "events", sponsor: "sponsors" } as const;
export type Entry = Awaited<ReturnType<typeof getEntry>>;

export const useEntry = (token: string, kind: Kind, id: string) =>
  useQuery({
    queryKey: ["entry", token, kind, id],
    queryFn: () => getEntry({ data: { token, kind, id } }),
    retry: false,
    // The preview's key lasts an hour; a tab left open gets a fresh one before that.
    refetchInterval: 40 * 60_000,
    refetchOnWindowFocus: false,
  });

/**
 * Holds the draft while it is edited and saves it a moment after the last change. `saved` counts saves, so the
 * preview knows when to draw again.
 */
export function useDraft(token: string, kind: Kind, id: string, first: Draft) {
  const [draft, setDraft] = useState(first);
  const [status, setStatus] = useState<"saved" | "waiting" | "saving" | "failed">("saved");
  const [saved, setSaved] = useState(0);
  // Whether anything was saved since the page was loaded or last published: a live entry then has changes waiting.
  const [edited, setEdited] = useState(false);
  const queries = useQueryClient();
  const latest = useRef(first);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<unknown> | null>(null);
  const dirty = useRef(false);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // One save at a time, in order: wait for the one in flight, then send whatever is newest.
    while (running.current) await running.current.catch(() => undefined);
    if (!dirty.current) return true;
    dirty.current = false;
    setStatus("saving");
    const sent = latest.current;
    const run = saveEntry({ data: { token, kind, id, draft: sent } });
    running.current = run;
    try {
      await run;
      setSaved((n) => n + 1);
      setEdited(true);
      setStatus(dirty.current ? "waiting" : "saved");
      return true;
    } catch (error) {
      dirty.current = true;
      setStatus("failed");
      toast(`Not saved: ${problemText(error)}`, true);
      return false;
    } finally {
      running.current = null;
      void queries.invalidateQueries({ queryKey: ["content", token] });
    }
  }, [token, kind, id, queries]);

  const change = useCallback(
    (patch: Partial<Draft>) => {
      latest.current = { ...latest.current, ...patch };
      setDraft(latest.current);
      dirty.current = true;
      setStatus("waiting");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 900);
    },
    [flush],
  );

  // Leaving with something unsaved: save it, and ask the browser to wait.
  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      if (!dirty.current && !running.current) return;
      void flush();
      event.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      void flush();
    };
  }, [flush]);

  return { draft, change, flush, status, saved, edited, settle: () => setEdited(false), latest: () => latest.current };
}

export function SaveNote({ status }: { status: ReturnType<typeof useDraft>["status"] }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
      {status === "saved" && (
        <>
          <Check className="size-4" /> Saved
        </>
      )}
      {(status === "waiting" || status === "saving") && (
        <>
          <Loader2 className="size-4 animate-spin" /> Saving
        </>
      )}
      {status === "failed" && <span className="text-red-fg">Not saved</span>}
    </span>
  );
}

/** Publish, and the less common things under a menu: earlier versions, taking it off the site, deleting it. */
export function EntryActions({
  token,
  kind,
  entry,
  editor,
  onRestored,
}: {
  token: string;
  kind: Kind;
  entry: Entry;
  editor: ReturnType<typeof useDraft>;
  onRestored: () => void;
}) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const word = kind;
  const [history, setHistory] = useState(false);
  const [asking, setAsking] = useState<"remove" | "unpublish" | null>(null);
  const [publishing, setPublishing] = useState(false);
  const refresh = () => queries.invalidateQueries();
  // What is on screen may be newer than what was last saved, so the tag follows the editor too.
  const state =
    entry.state === "live" && (editor.edited || editor.status !== "saved") ? ("changed" as const) : entry.state;
  const [later, setLater] = useState<string | null>(null);
  const time = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  /** `at` is a time to come; without it the entry is on the site at once. */
  const publish = async (at?: number) => {
    setPublishing(true);
    try {
      if (!(await editor.flush())) return;
      await publishEntry({ data: { token, kind, id: entry.id, ...(at ? { at } : {}) } });
      await refresh();
      editor.settle();
      setLater(null);
      toast(
        at
          ? `Scheduled. It goes on your site ${time(at)}.`
          : entry.state === "draft" || entry.scheduledFor
            ? `Published. It is on your site now.`
            : "Your changes are on your site now.",
      );
    } catch (error) {
      toast(problemText(error), true);
    } finally {
      setPublishing(false);
    }
  };
  // The hour after this one, as the date and time field writes it, in the person's own time zone.
  const soon = () => {
    const next = new Date(Date.now() + 3_600_000);
    next.setMinutes(0, 0, 0);
    return new Date(next.getTime() - next.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  };
  const chosen = later ? new Date(later).getTime() : Number.NaN;
  const unpublish = useAct(() => unpublishEntry({ data: { token, kind, id: entry.id } }), {
    done: `It is off your site. The draft is still here.`,
  });
  const remove = useAct(() => removeEntry({ data: { token, kind, id: entry.id } }), {
    done: "Deleted",
    after: () =>
      void navigate({
        to: "/portal/$token/content",
        params: { token },
        search: { tab: TAB[kind] },
      }),
  });
  return (
    <>
      <span className="hidden items-center gap-2 sm:inline-flex">
        <StateTag state={state} />
        {entry.scheduledFor && <span className="hidden text-sm text-muted lg:inline">{time(entry.scheduledFor)}</span>}
      </span>
      <SaveNote status={editor.status} />
      {entry.address && (
        <a
          href={entry.address}
          target="_blank"
          rel="noreferrer"
          className="hidden h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-ink-2 hover:bg-hover md:inline-flex"
        >
          View on site <ExternalLink className="size-3.5" />
        </a>
      )}
      <Button
        look="primary"
        busy={publishing && later === null}
        disabled={state === "live"}
        // Changes to one that is waiting for its time keep that time.
        onClick={() => void publish(state === "changed" ? (entry.scheduledFor ?? undefined) : undefined)}
      >
        {entry.state === "draft"
          ? "Publish"
          : state === "live"
            ? "Published"
            : state === "scheduled"
              ? "Publish now"
              : "Publish changes"}
      </Button>
      <Menu trigger={<Button look="ghost" aria-label="More" icon={<MoreHorizontal />} />}>
        {(entry.state === "draft" || entry.scheduledFor) && (
          <MenuItem icon={<CalendarClock />} onSelect={() => setLater(soon())}>
            {entry.scheduledFor ? "Change the time" : "Publish later"}
          </MenuItem>
        )}
        <MenuItem icon={<History />} onSelect={() => setHistory(true)}>
          Earlier versions
        </MenuItem>
        {entry.state !== "draft" && (
          <MenuItem icon={<Undo2 />} onSelect={() => setAsking("unpublish")}>
            {entry.scheduledFor ? "Cancel the schedule" : "Take off the site"}
          </MenuItem>
        )}
        <MenuLine />
        <MenuItem icon={<Trash2 />} danger onSelect={() => setAsking("remove")}>
          Delete this {word}
        </MenuItem>
      </Menu>
      <Versions
        token={token}
        kind={kind}
        id={entry.id}
        open={history}
        onClose={() => setHistory(false)}
        onRestored={() => {
          setHistory(false);
          onRestored();
        }}
      />
      <Modal
        open={later !== null}
        onClose={() => setLater(null)}
        title={`Publish this ${word} later`}
        footer={
          <Button
            look="primary"
            busy={publishing}
            disabled={!(chosen > Date.now())}
            onClick={() => void publish(chosen)}
          >
            Schedule
          </Button>
        }
      >
        <Field
          label="When it goes on your site"
          hint={`It appears on your site by itself at this time. Until then you can keep changing it, publish it sooner, or take it off.`}
        >
          <Input
            type="datetime-local"
            value={later ?? ""}
            min={soon().slice(0, 11) + "00:00"}
            onChange={(event) => setLater(event.target.value)}
          />
        </Field>
        {later && !(chosen > Date.now()) && (
          <p className="mt-2 text-sm text-red-fg">Choose a time that is still to come.</p>
        )}
      </Modal>
      <Confirm
        open={asking === "unpublish"}
        onClose={() => setAsking(null)}
        title={entry.scheduledFor ? `Cancel the schedule?` : `Take this ${word} off your site?`}
        text={
          entry.scheduledFor
            ? "It will not go on your site. It stays here as a draft and can be published or scheduled again."
            : "Visitors will no longer find it. It stays here as a draft and can be published again."
        }
        action={entry.scheduledFor ? "Cancel it" : "Take it off"}
        onConfirm={() => {
          unpublish.mutate(undefined);
          setAsking(null);
        }}
      />
      <Confirm
        open={asking === "remove"}
        onClose={() => setAsking(null)}
        title={`Delete this ${word}?`}
        text={`It is removed from here${entry.state === "draft" ? "" : " and from your site"}, with its earlier versions. This cannot be undone.`}
        action="Delete"
        onConfirm={() => {
          remove.mutate(undefined);
          setAsking(null);
        }}
      />
    </>
  );
}

function Versions({
  token,
  kind,
  id,
  open,
  onClose,
  onRestored,
}: {
  token: string;
  kind: Kind;
  id: string;
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
}) {
  const q = useQuery({
    queryKey: ["versions", token, kind, id],
    queryFn: () => getVersions({ data: { token, kind, id } }),
    enabled: open,
  });
  const restore = useAct((versionId: string) => restoreVersion({ data: { token, kind, id, versionId } }), {
    done: "Brought back as your draft. Publish it to put it on your site.",
    after: onRestored,
  });
  return (
    <Modal open={open} onClose={onClose} title="Earlier versions">
      {!q.data ? (
        <p className="py-6 text-center text-sm text-muted">Loading…</p>
      ) : q.data.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Versions appear here as you save and publish.</p>
      ) : (
        <ul>
          {q.data.map((version, at) => (
            <li key={version.id} className="flex items-center gap-3 border-b border-line py-2.5 text-sm last:border-0">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  {new Date(version.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  {version.published && (
                    <span className="rounded-full bg-green-bg px-2 py-0.5 text-xs font-medium text-green-fg">
                      Published
                    </span>
                  )}
                </p>
                <p className="truncate text-muted">
                  {version.who}, {version.words.toLocaleString()} {version.words === 1 ? "word" : "words"}
                  {version.photos > 0 && `, ${version.photos} ${version.photos === 1 ? "photo" : "photos"}`}
                </p>
              </div>
              {at === 0 ? (
                <span className="text-muted">Newest</span>
              ) : (
                <Button
                  busy={restore.isPending && restore.variables === version.id}
                  onClick={() => restore.mutate(version.id)}
                >
                  Bring back
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/**
 * The page as the client's own site draws it, from the draft. It is drawn again after each save. A phone-width
 * and a full-width view, since most visitors are on a phone.
 */
export function Preview({ url, saved, className }: { url: string | null; saved: number; className?: string }) {
  const [width, setWidth] = useState<"phone" | "wide">("wide");
  if (!url)
    return (
      <div
        className={cx(
          "grid place-items-center rounded-2xl bg-raised p-8 text-center text-sm text-muted shadow-card",
          className,
        )}
      >
        The preview appears here once your site has been set up.
      </div>
    );
  return (
    <div className={cx("flex min-h-0 flex-col overflow-hidden rounded-2xl bg-raised shadow-card", className)}>
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-line px-3 text-sm">
        <span className="text-muted">How it will look on your site</span>
        <div className="flex gap-1">
          {(["phone", "wide"] as const).map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={width === one}
              onClick={() => setWidth(one)}
              className={cx(
                "h-7 rounded-md px-2",
                width === one ? "bg-accent/10 text-accent" : "text-ink-2 hover:bg-hover",
              )}
            >
              {one === "phone" ? "Phone" : "Computer"}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-sunken">
        <iframe
          // A new address each save, so the page is fetched again and not shown from memory.
          src={`${url}&v=${saved}`}
          title="Preview"
          // Their own site, drawn as a visitor gets it: its scripts run, but it cannot reach into this page.
          sandbox="allow-scripts allow-same-origin allow-popups"
          className={cx(
            "mx-auto block h-full min-h-[70vh] border-0 bg-white",
            width === "phone" ? "w-[390px]" : "w-full",
          )}
        />
      </div>
    </div>
  );
}
