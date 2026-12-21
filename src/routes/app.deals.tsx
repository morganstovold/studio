import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarClock, MoreHorizontal, Plus, SquareKanban } from "lucide-react";
import { useState } from "react";

import { useDelete, useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import {
  Avatar,
  Button,
  Confirm,
  cx,
  DatePick,
  Dot,
  Editable,
  Failed,
  Field,
  Input,
  Leaving,
  Loading,
  Menu,
  MenuItem,
  Modal,
} from "~/components/ui.tsx";
import { day, mid, money } from "~/lib/format.ts";
import { OPEN_STAGES, STAGES } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";
import type { listDeals } from "~/server/fns.ts";

export const Route = createFileRoute("/app/deals")({ component: DealsPage });

type Deal = Awaited<ReturnType<typeof listDeals>>[number];

function DealsPage() {
  const { create } = useShell();
  const list = useQuery(load.deals);
  const [dragging, setDragging] = useState<Deal>();
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<Deal>();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const update = useSave("deals");
  const remove = useDelete("deals", "Deal deleted");

  const move = (deal: Deal, stage: string) => {
    if (deal.stage === stage) return;
    const position = Date.now();
    update.mutate({ id: deal.id, values: { stage, position } });
  };
  const drop = ({ active, over }: DragEndEvent) => {
    setDragging(undefined);
    const deal = list.data?.find((d) => d.id === active.id);
    if (deal && over) move(deal, String(over.id));
  };
  const open = (list.data ?? []).filter((d) => OPEN_STAGES.includes(d.stage));
  const edited = list.data?.find((d) => d.id === editing);

  return (
    <>
      <Top icon={<SquareKanban />} title="Deals">
        {list.data && (
          <span className="text-sm text-muted max-sm:hidden">
            {open.length} open, {money(open.reduce((sum, d) => sum + d.monthly, 0))} a month
          </span>
        )}
        <Button look="primary" icon={<Plus />} onClick={() => create("deals")}>
          New deal
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={({ active }) => setDragging(list.data.find((d) => d.id === active.id))}
          onDragCancel={() => setDragging(undefined)}
          onDragEnd={drop}
        >
          <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-3">
            {STAGES.map((stage) => {
              const deals = list.data
                .filter((d) => d.stage === stage.value)
                .toSorted((a, b) => a.position - b.position);
              return (
                <Lane key={stage.value} id={stage.value}>
                  <div className="flex h-10 shrink-0 items-center gap-2 px-3 text-sm">
                    <Dot tone={stage.tone} />
                    <span className="font-medium">{stage.label}</span>
                    <span className="text-muted tabular-nums">{deals.length}</span>
                  </div>
                  <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pt-px pb-3">
                    {deals.map((d) => (
                      <Card
                        key={d.id}
                        deal={d}
                        faded={dragging?.id === d.id}
                        onEdit={() => setEditing(d.id)}
                        onMove={(to) => move(d, to)}
                        onDelete={() => setDeleting(d)}
                      />
                    ))}
                  </div>
                </Lane>
              );
            })}
          </div>
          <DragOverlay dropAnimation={null}>
            {dragging && <Face deal={dragging} className="rotate-2 shadow-float" />}
          </DragOverlay>
        </DndContext>
      )}
      <Leaving>
        {edited && (
          <Modal open onClose={() => setEditing(undefined)} title="Edit deal">
            <div className="space-y-4">
              <Field label="Name">
                <Input
                  defaultValue={edited.name}
                  onBlur={(e) =>
                    e.target.value.trim() &&
                    e.target.value !== edited.name &&
                    update.mutate({ id: edited.id, values: { name: e.target.value } })
                  }
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                {(["monthly", "setup"] as const).map((key) => (
                  <Field key={key} label={key === "monthly" ? "Monthly price ($)" : "Setup fee ($)"}>
                    <Input
                      type="number"
                      min={0}
                      defaultValue={String(edited[key] / 100)}
                      onBlur={(e) =>
                        update.mutate({ id: edited.id, values: { [key]: Math.round(Number(e.target.value) * 100) } })
                      }
                    />
                  </Field>
                ))}
              </div>
              <div className="text-sm">
                <span className="font-medium text-ink-2">Next step</span>
                <Editable
                  label="Next step"
                  value={edited.nextStep}
                  onSave={(nextStep) => update.mutate({ id: edited.id, values: { nextStep } })}
                />
              </div>
              <Field label="When">
                <DatePick
                  plain
                  label="Next step day"
                  value={edited.nextStepAt}
                  onPick={(nextStepAt) => update.mutate({ id: edited.id, values: { nextStepAt } })}
                />
              </Field>
            </div>
          </Modal>
        )}
      </Leaving>
      <Confirm
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        title="Delete this deal?"
        text="The company and its history stay. This cannot be undone."
        action="Delete deal"
        onConfirm={() => deleting && remove.mutate([deleting.id])}
      />
    </>
  );
}

function Lane({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section
      ref={setNodeRef}
      className={cx("flex w-68 shrink-0 flex-col rounded-xl", isOver ? "bg-accent-soft" : "bg-sunken")}
    >
      {children}
    </section>
  );
}

function Face({ deal, className, children }: { deal: Deal; className?: string; children?: React.ReactNode }) {
  const late = deal.nextStepAt !== null && deal.nextStepAt < Date.now();
  return (
    <div className={cx("rounded-[10px] bg-raised p-3 text-sm shadow-card", className)}>
      <div className="flex items-start gap-2">
        <Avatar name={deal.companyName ?? deal.name} />
        <span className="min-w-0 flex-1 leading-5 font-medium">
          {deal.companyId ? (
            <Link to="/app/companies/$id" params={{ id: deal.companyId }} className="hover:underline" draggable={false}>
              {deal.companyName}
            </Link>
          ) : (
            deal.name
          )}
        </span>
        {children}
      </div>
      <p className="mt-2 text-ink-2 tabular-nums">{deal.monthly ? `${money(deal.monthly)} a month` : "No price yet"}</p>
      {OPEN_STAGES.includes(deal.stage) && (
        <p className={cx("mt-1.5 flex items-center gap-1.5 text-xs", late ? "text-red-fg" : "text-muted")}>
          <CalendarClock className="size-3 shrink-0" />
          <span className="truncate">
            {deal.nextStepAt ? `${deal.nextStep || "Next step"}, ${mid(day(deal.nextStepAt))}` : "No next step"}
          </span>
        </p>
      )}
    </div>
  );
}

function Card({
  deal,
  faded,
  onEdit,
  onMove,
  onDelete,
}: {
  deal: Deal;
  faded: boolean;
  onEdit: () => void;
  onMove: (stage: string) => void;
  onDelete: () => void;
}) {
  const { setNodeRef, listeners } = useDraggable({ id: deal.id });
  return (
    <div ref={setNodeRef} {...listeners} className={cx("touch-manipulation", faded && "opacity-35")}>
      <Face deal={deal}>
        <Menu
          trigger={
            <button
              type="button"
              aria-label={`Options for ${deal.name}`}
              onPointerDown={(e) => e.stopPropagation()}
              className="-mt-1 -mr-1 rounded-md p-1 text-muted hover:bg-hover"
            >
              <MoreHorizontal className="size-4" />
            </button>
          }
        >
          <MenuItem onSelect={onEdit}>Edit deal</MenuItem>
          {STAGES.filter((s) => s.value !== deal.stage).map((s) => (
            <MenuItem key={s.value} icon={<Dot tone={s.tone} />} onSelect={() => onMove(s.value)}>
              Move to {s.label}
            </MenuItem>
          ))}
          <MenuItem danger onSelect={onDelete}>
            Delete deal
          </MenuItem>
        </Menu>
      </Face>
    </div>
  );
}
