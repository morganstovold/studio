import {
  Ban,
  CheckSquare,
  CircleDollarSign,
  Eye,
  FileSignature,
  Footprints,
  Inbox,
  type LucideIcon,
  Mail,
  MessageSquareText,
  MoveRight,
  Pencil,
  Phone,
  Plus,
  Reply,
  Sparkles,
  StickyNote,
  Wrench,
} from "lucide-react";

import { ago } from "~/lib/format.ts";

import { cx } from "./ui.tsx";

const ICON: Record<string, LucideIcon> = {
  created: Plus,
  intake: Inbox,
  edit: Pencil,
  note: StickyNote,
  task: CheckSquare,
  stage: MoveRight,
  email_in: Reply,
  email_out: Mail,
  outreach_email: Mail,
  call: Phone,
  visit: Footprints,
  concept: Sparkles,
  agreement: FileSignature,
  quote: CircleDollarSign,
  paid: CircleDollarSign,
  billing: CircleDollarSign,
  change: Wrench,
  form: MessageSquareText,
  blocked: Ban,
  opened_preview: Eye,
  opened_page: Eye,
};

export function EventIcon({ kind }: { kind: string }) {
  const Icon = ICON[kind] ?? Pencil;
  return (
    <span
      className={cx(
        "flex size-6 shrink-0 items-center justify-center rounded-full border border-line-2 bg-surface",
        kind === "paid" ? "text-green-fg" : "text-muted",
      )}
    >
      <Icon className="size-3" />
    </span>
  );
}

interface Event {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly detail: string | null;
  readonly actor: string;
  readonly createdAt: number;
}

export function Timeline({ events, onRemove }: { events: readonly Event[]; onRemove?: (id: string) => void }) {
  let month = "";
  return (
    <ol className="relative">
      <span aria-hidden className="absolute top-3 bottom-3 left-3 w-px bg-line-2" />
      {events.map((e) => {
        const name = new Date(e.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" });
        const first = name !== month;
        month = name;
        return (
          <li key={e.id}>
            {first && <p className="relative bg-surface pt-3 pb-2 text-xs font-medium text-muted">{name}</p>}
            <div className="group relative flex gap-3 py-2">
              <EventIcon kind={e.kind} />
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-sm">
                  <span className="font-medium">{e.title}</span>
                  <span className="text-muted">
                    {e.actor !== "You" && !e.title.startsWith(e.actor) && ` by ${e.actor}`} ·{" "}
                    <time title={new Date(e.createdAt).toLocaleString("en-US")}>{ago(e.createdAt)}</time>
                  </span>
                </p>
                {e.detail && (
                  <p className="mt-0.5 line-clamp-3 text-sm break-words whitespace-pre-line text-ink-2">{e.detail}</p>
                )}
              </div>
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove from activity: ${e.title}`}
                  title="Remove from activity"
                  onClick={() => onRemove(e.id)}
                  className="mt-0.5 size-6 shrink-0 rounded text-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
                >
                  ×
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
