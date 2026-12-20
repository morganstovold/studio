import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckSquare, Plus } from "lucide-react";

import { Top, useShell } from "~/components/shell.tsx";
import { TaskList } from "~/components/tasks.tsx";
import { Button, cx, Empty, Failed, Loading } from "~/components/ui.tsx";
import { DAY } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import type { listTasks } from "~/server/fns.ts";

export const Route = createFileRoute("/app/tasks")({ component: TasksPage });

type Task = Awaited<ReturnType<typeof listTasks>>[number];

function TasksPage() {
  const { create } = useShell();
  const list = useQuery(load.tasks);
  const today = new Date().setHours(0, 0, 0, 0);
  const groups: [string, (t: Task) => boolean][] = [
    ["Overdue", (t) => !t.doneAt && !!t.dueAt && t.dueAt < today],
    ["Today", (t) => !t.doneAt && !!t.dueAt && t.dueAt >= today && t.dueAt < today + DAY],
    ["Upcoming", (t) => !t.doneAt && !!t.dueAt && t.dueAt >= today + DAY],
    ["No date", (t) => !t.doneAt && !t.dueAt],
    ["Finished in the last two weeks", (t) => !!t.doneAt],
  ];
  const open = (list.data ?? []).filter((t) => !t.doneAt).length;
  const late = (list.data ?? []).filter(groups[0]![1]).length;
  return (
    <>
      <Top icon={<CheckSquare />} title="Tasks">
        <Button look="primary" icon={<Plus />} onClick={() => create("tasks")}>
          New task
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty
          icon={<CheckSquare />}
          title="No tasks"
          action={
            <Button look="primary" onClick={() => create("tasks")}>
              Add a task
            </Button>
          }
        >
          Keep track of calls to make and things you promised.
        </Empty>
      ) : (
        <div className="overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-5 py-8 md:px-8">
            <p className="font-serif text-2xl tracking-tight">
              {open === 0 ? "Nothing left to do." : `${open} ${open === 1 ? "thing" : "things"} to do`}
              {late > 0 && <span className="text-red-fg">, {late} overdue</span>}
            </p>
            {groups.map(([label, belongs]) => {
              const tasks = list.data.filter(belongs);
              if (tasks.length === 0) return null;
              return (
                <section key={label} className="mt-8">
                  <h2
                    className={cx(
                      "mb-2 flex items-baseline gap-2 text-xs font-medium tracking-wide uppercase",
                      label === "Overdue" ? "text-red-fg" : "text-muted",
                    )}
                  >
                    {label} <span className="font-normal">{tasks.length}</span>
                  </h2>
                  <div className="overflow-hidden rounded-xl border border-line bg-raised shadow-btn [&_li:last-child]:border-b-0">
                    <TaskList tasks={tasks} showCompany />
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
