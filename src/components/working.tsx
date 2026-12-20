import { Check, Circle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { type Activity, newest, type Note, partsDone, percent, STEPS } from "~/lib/activity.ts";
import { stepOf } from "~/lib/builds.ts";
import { upper } from "~/lib/format.ts";

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

function NoteLine({ note, token }: { note: Note; token: string }) {
  return (
    <li className="min-w-0">
      <p className="leading-relaxed [overflow-wrap:anywhere]">{note.text}</p>
      {!!note.colors?.length && (
        <div className="mt-1.5 mb-1 flex gap-1" aria-hidden>
          {note.colors.map((color, i) => (
            // Two parts of a design can share a color.
            <span key={`${color}${i}`} className="size-5 rounded-md shadow-card" style={{ backgroundColor: color }} />
          ))}
        </div>
      )}
      {!!note.pictures?.length && (
        <div className="mt-1.5 mb-1 flex flex-wrap gap-1.5" aria-hidden>
          {note.pictures.map((n) => (
            <img key={n} src={`/c/${token}/i/${n}`} alt="" className="h-11 w-14 rounded-md bg-hover object-cover" />
          ))}
        </div>
      )}
    </li>
  );
}

type State = "done" | "now" | "next";
function Mark({ state }: { state: State }) {
  if (state === "done") return <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-label="Done" />;
  if (state === "now")
    return <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-accent" aria-label="In progress" />;
  return <Circle className="mt-0.5 size-4 shrink-0 text-line-2" aria-label="To do" />;
}

/** The sections from the plan, ticked off as they are written. */
function Parts({ now }: { now: Activity }) {
  const written = now.html ? partsDone(now.html) : -1;
  return (
    <ol className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-4 gap-y-1.5">
      {now.parts.map((part, i) => {
        const state: State = i < written ? "done" : i === Math.max(written, 0) && now.html ? "now" : "next";
        return (
          <li key={`${i}${part}`} className={`flex gap-2 ${state === "next" ? "text-muted" : ""}`}>
            <Mark state={state} />
            <span className="min-w-0">{upper(part)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What Claude plans to do, has done, is doing and is thinking about, as it happens. */
export function Working({ now, token }: { now: Activity; token: string }) {
  const [at, setAt] = useState(Date.now());
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const current = now.stages.at(-1);
  // Keeps the step being worked on in sight when the list is longer than the space for it.
  useEffect(() => {
    // Some browsers hand back a promise here, which an effect may not return.
    void line.current?.scrollIntoView({ block: "nearest" });
  }, [now.stages.length, current?.notes.length]);
  const thought = newest(now.thought);
  const done = percent(now, at);
  // Steps still to come: what is in the plan after the one being worked on.
  const ahead = now.plan.slice(current ? now.plan.lastIndexOf(current.title) + 1 : 0);
  const building = current?.title === STEPS.build && now.parts.length > 0;
  const writing = building && now.html ? now.parts[Math.min(partsDone(now.html), now.parts.length - 1)] : undefined;
  return (
    <div className="text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">{writing ? `Writing the ${writing} section` : stepOf(now)}</h2>
        <span className="text-xs text-muted tabular-nums">{done}%</span>
      </div>
      <div aria-hidden className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-hover">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear"
          style={{ width: `${done}%` }}
        />
      </div>
      <p className="mt-2 mb-4 flex justify-between gap-3 text-xs text-muted tabular-nums">
        <span>
          {now.plan.length > 0 && current
            ? `Step ${Math.max(1, now.plan.lastIndexOf(current.title) + 1)} of ${now.plan.length}`
            : "Getting ready"}
        </span>
        <span aria-hidden>{clock(at - now.since)}</span>
      </p>
      <output className="sr-only">{stepOf(now)}</output>
      <ol className="space-y-3">
        {now.stages.map((stage, i) => {
          const active = i === now.stages.length - 1;
          return (
            <li key={`${i}${stage.title}`} ref={active ? line : undefined} className="flex gap-2.5">
              <Mark state={active ? "now" : "done"} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className={active ? "font-medium" : "text-ink-2"}>{stage.title}</p>
                  <span className="text-xs text-muted tabular-nums" aria-hidden>
                    {clock((stage.until ?? at) - stage.since)}
                  </span>
                </div>
                {stage.notes.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-muted">
                    {stage.notes.map((note, n) => (
                      <NoteLine key={`${n}${note.text}`} note={note} token={token} />
                    ))}
                  </ul>
                )}
                {active && building && <Parts now={now} />}
                {active && thought && (
                  // Shows the last few lines. Older ones slide up and fade out.
                  <div
                    aria-hidden
                    className="mt-2 flex max-h-31 flex-col justify-end overflow-hidden border-l-2 border-line-2 pl-3"
                    style={{ maskImage: "linear-gradient(transparent, black 1.75rem)" }}
                  >
                    <p className="pt-5 leading-relaxed whitespace-pre-line text-ink-2">{thought}</p>
                  </div>
                )}
              </div>
            </li>
          );
        })}
        {ahead.map((title) => (
          <li key={title} className="flex gap-2.5 text-muted">
            <Mark state="next" />
            <p>{title}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
