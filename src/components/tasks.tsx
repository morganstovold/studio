import { Link } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";

import { useDelete, useSave } from "./records.ts";
import { Avatar, Button, Checkbox, cx, DatePick, Editable } from "./ui.tsx";

interface Task {
  readonly id: string;
  readonly title: string;
  readonly companyId: string | null;
  readonly companyName?: string | null;
  readonly dueAt: number | null;
  readonly doneAt: number | null;
}

export function TaskList({ tasks, showCompany }: { tasks: readonly Task[]; showCompany?: boolean }) {
  const update = useSave("tasks");
  const remove = useDelete("tasks", "Task deleted");
  return (
    <ul>
      {tasks.map((t) => (
        <li key={t.id} className="group flex min-h-12 items-center gap-3 border-b border-line px-4 text-sm">
          <Checkbox
            round
            on={!!t.doneAt}
            label={`Finish ${t.title}`}
            onChange={(on) => update.mutate({ id: t.id, values: { doneAt: on ? Date.now() : null } })}
          />
          <div className={cx("min-w-0 flex-1", !!t.doneAt && "text-muted line-through")}>
            <Editable
              label="Task"
              value={t.title}
              onSave={(title) => title && update.mutate({ id: t.id, values: { title } })}
            />
          </div>
          {showCompany && t.companyId && (
            <Link
              to="/app/companies/$id"
              params={{ id: t.companyId }}
              className="flex max-w-48 items-center gap-1.5 text-ink-2 hover:underline max-sm:hidden"
            >
              <Avatar name={t.companyName ?? ""} size={18} />
              <span className="truncate">{t.companyName}</span>
            </Link>
          )}
          <DatePick label="Due" value={t.dueAt} onPick={(dueAt) => update.mutate({ id: t.id, values: { dueAt } })} />
          <Button
            look="ghost"
            aria-label="Delete task"
            icon={<Trash2 />}
            onClick={() => remove.mutate([t.id])}
            className="-mr-2 size-7! opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          />
        </li>
      ))}
    </ul>
  );
}
