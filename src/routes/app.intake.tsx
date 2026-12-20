import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ExternalLink, Inbox, Mail, Phone, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";

import { Top } from "~/components/shell.tsx";
import { Button, Confirm, cx, Empty, Failed, Loading, Segmented, Tag, useAct } from "~/components/ui.tsx";
import { ago, mid } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { addIntake, clearJunk, type listIntakes, markIntake } from "~/server/fns.ts";

export const Route = createFileRoute("/app/intake")({ component: IntakePage });

type Row = Awaited<ReturnType<typeof listIntakes>>;
type View = "new" | "added" | "junk";
const EMPTY: Record<View, [string, string]> = {
  new: ["Nothing new", "Enquiries sent through the form on your front page arrive here."],
  added: ["Nothing added yet", "Enquiries you add to the pipeline are kept here, with a link to the company."],
  junk: ["No junk", "Enquiries you mark as junk wait here until you clear them."],
};

function IntakePage() {
  const list = useQuery(load.intakes);
  const [view, setView] = useState<View>("new");
  const [open, setOpen] = useState<string>();
  const [clearing, setClearing] = useState(false);
  const navigate = useNavigate();

  const add = useAct((id: string) => addIntake({ data: { id } }), {
    done: "Added to the pipeline",
    after: ({ companyId }) => void navigate({ to: "/app/companies/$id", params: { id: companyId } }),
  });
  const mark = useAct((input: { id: string; junk: boolean }) => markIntake({ data: input }), {
    done: "Moved",
  });
  const clear = useAct(() => clearJunk(), { done: (n) => `${n} removed for good` });

  const all = list.data ?? [];
  const count = (v: View) => all.filter((r) => r.status === v).length;
  const rows = all.filter((r) => r.status === view);
  const shown = rows.find((r) => r.id === open) ?? rows[0];

  return (
    <>
      <Top icon={<Inbox />} title="Intake">
        {view === "junk" && rows.length > 0 && (
          <Button icon={<Trash2 />} onClick={() => setClearing(true)}>
            Clear junk
          </Button>
        )}
      </Top>
      <div className="flex min-h-13 shrink-0 items-center gap-3 border-b border-line px-5">
        <Segmented
          label="Which enquiries"
          value={view}
          onPick={setView}
          options={(["new", "added", "junk"] as const).map((v) => ({
            value: v,
            label: (
              <>
                {v === "new" ? "New" : v === "added" ? "In the pipeline" : "Junk"}
                <span className="text-muted tabular-nums">{count(v)}</span>
              </>
            ),
          }))}
        />
        <span className="ml-auto text-xs text-muted max-sm:hidden">From the form on your front page</span>
      </div>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : !shown ? (
        <Empty icon={<Inbox />} title={EMPTY[view][0]}>
          {EMPTY[view][1]}
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1 max-lg:flex-col">
          <ul
            className="w-full shrink-0 overflow-y-auto border-line max-lg:max-h-64 max-lg:border-b lg:w-96 lg:border-r"
            aria-label="Enquiries"
          >
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setOpen(r.id)}
                  aria-current={r.id === shown.id ? "true" : undefined}
                  className={cx(
                    "block w-full border-b border-line px-5 py-3.5 text-left text-sm transition-colors duration-100",
                    r.id === shown.id ? "bg-sunken" : "hover:bg-sunken",
                  )}
                >
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{r.business}</span>
                    <span className="shrink-0 text-xs text-muted">{mid(ago(r.createdAt))}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-muted">
                    {r.contact}
                    {r.city ? `, ${r.city}` : ""}
                  </span>
                  <span className="mt-1 line-clamp-2 text-ink-2">{r.wants}</span>
                </button>
              </li>
            ))}
          </ul>
          <Detail
            key={shown.id}
            row={shown}
            busy={add.isPending || mark.isPending}
            onAdd={() => add.mutate(shown.id)}
            onJunk={(junk) => mark.mutate({ id: shown.id, junk })}
          />
        </div>
      )}
      <Confirm
        open={clearing}
        onClose={() => setClearing(false)}
        title="Clear all junk?"
        text="Every enquiry marked as junk is removed for good, with its photos. This cannot be undone."
        action="Clear junk"
        onConfirm={() => {
          setClearing(false);
          clear.mutate(undefined);
        }}
      />
    </>
  );
}

function Detail({
  row: r,
  busy,
  onAdd,
  onJunk,
}: {
  row: Row[number];
  busy: boolean;
  onAdd: () => void;
  onJunk: (junk: boolean) => void;
}) {
  return (
    <article className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-6 py-7 lg:px-10">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-serif text-3xl leading-9 tracking-tight break-words">{r.business}</h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted">
              <Tag tone={r.kind === "charity" ? "violet" : "amber"}>
                {r.kind === "charity" ? "Nonprofit" : "Business"}
              </Tag>
              {r.city && <span>{r.city}</span>}
              <span>Sent {mid(ago(r.createdAt))}</span>
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {r.status === "new" && (
              <>
                <Button disabled={busy} onClick={() => onJunk(true)}>
                  Junk
                </Button>
                <Button look="primary" icon={<ArrowRight />} busy={busy} onClick={onAdd}>
                  Add to pipeline
                </Button>
              </>
            )}
            {r.status === "junk" && (
              <Button icon={<Undo2 />} disabled={busy} onClick={() => onJunk(false)}>
                Not junk
              </Button>
            )}
            {r.status === "added" && r.companyId && (
              <Link
                to="/app/companies/$id"
                params={{ id: r.companyId }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-2 bg-raised px-3 text-sm font-medium shadow-btn hover:bg-hover"
              >
                Open company <ArrowRight className="size-4" />
              </Link>
            )}
          </div>
        </div>

        <dl className="mt-7 grid gap-x-8 gap-y-4 border-y border-line py-5 text-sm sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs text-muted">From</dt>
            <dd className="mt-0.5 truncate font-medium">{r.contact}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted">Reach them</dt>
            <dd className="mt-0.5 space-y-0.5">
              <a href={`mailto:${r.email}`} className="flex items-center gap-1.5 truncate hover:underline">
                <Mail className="size-3.5 shrink-0 text-muted" />
                <span className="truncate">{r.email}</span>
              </a>
              {r.phone && (
                <a href={`tel:${r.phone}`} className="flex items-center gap-1.5 hover:underline">
                  <Phone className="size-3.5 shrink-0 text-muted" />
                  {r.phone}
                </a>
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted">Current site</dt>
            <dd className="mt-0.5">
              {r.website ? (
                <a
                  href={r.website}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="flex items-center gap-1.5 hover:underline"
                >
                  <span className="truncate">{r.website.replace(/^https?:\/\//, "")}</span>
                  <ExternalLink className="size-3.5 shrink-0 text-muted" />
                </a>
              ) : (
                <span className="text-muted">None yet</span>
              )}
            </dd>
          </div>
        </dl>

        <section className="mt-7">
          <h3 className="font-serif text-[1.0625rem] tracking-tight">What they want</h3>
          <p className="mt-2 max-w-prose leading-relaxed break-words whitespace-pre-line text-ink-2">{r.wants}</p>
        </section>
        {r.dislikes && (
          <section className="mt-7">
            <h3 className="font-serif text-[1.0625rem] tracking-tight">What they do not like about their site</h3>
            <p className="mt-2 max-w-prose leading-relaxed break-words whitespace-pre-line text-ink-2">{r.dislikes}</p>
          </section>
        )}
        {r.photos > 0 && (
          <section className="mt-7">
            <h3 className="font-serif text-[1.0625rem] tracking-tight">What they sent</h3>
            <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
              {Array.from({ length: r.photos }, (_, n) => (
                <li key={n}>
                  <a href={`/api/intake/${r.id}/${n}`} target="_blank" rel="noreferrer">
                    <img
                      src={`/api/intake/${r.id}/${n}`}
                      alt={`Number ${n + 1} of ${r.photos}`}
                      loading="lazy"
                      className="aspect-square w-full rounded-lg bg-sunken object-cover"
                    />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}
