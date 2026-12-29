import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Select,
  SelectContent,
  SelectEmpty,
  SelectInput,
  SelectItem,
  SelectItemIndicator,
  SelectList,
  SelectTrigger,
} from "@ui-sdk/react/select";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { type SubmitEvent, useId, useRef, useState } from "react";

import { dateInput, fromDateInput } from "~/lib/format.ts";
import { CHANGE_SIZE, COMPANY_KIND, COMPANY_STATUS, STAGES, slugFrom } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";
import { createRecord } from "~/server/fns.ts";

import { Avatar, Button, cx, DatePick, Field, Input, Leaving, Modal, Pick, Textarea, useAct } from "./ui.tsx";

export type Creatable = "companies" | "people" | "deals" | "tasks" | "sites" | "changeRequests";

const TITLE: Record<Creatable, string> = {
  companies: "New company",
  people: "New person",
  deals: "New deal",
  tasks: "New task",
  sites: "New site",
  changeRequests: "New change request",
};

const ADD = "add-a-company";

/** Finds a company by typing. One that is missing can be added in a window on top, without losing this form. */
export function CompanyPicker({ value, onPick }: { value: string | null; onPick: (id: string | null) => void }) {
  const companies = useQuery(load.companies);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = companies.data ?? [];
  const now = list.find((c) => c.id === value);
  const item = "flex h-8 items-center gap-2 rounded-md px-2 text-sm outline-none data-[highlighted]:bg-hover";
  return (
    <>
      <Select
        items={[...list.map((c) => ({ value: c.id, label: c.name })), { value: ADD, label: "New company" }]}
        value={value}
        open={open}
        onOpenChange={setOpen}
        onValueChange={(next) => (next === ADD ? setAdding(true) : onPick(next as string | null))}
      >
        <SelectTrigger className="flex h-8.5 w-full items-center gap-2 rounded-lg border border-line-2 bg-raised px-2.5 text-left text-base shadow-btn hover:border-muted/60">
          {now && <Avatar name={now.name} />}
          <span className={cx("flex-1 truncate", !now && "text-muted")}>{now?.name ?? "Choose a company"}</span>
          <ChevronsUpDown className="size-3.5 text-muted" />
        </SelectTrigger>
        <SelectContent
          initialFocus={() => search.current}
          align="start"
          sideOffset={4}
          className="float w-(--anchor-width) min-w-64"
        >
          <SelectInput
            ref={search}
            aria-label="Search companies"
            placeholder="Search companies"
            className="mb-1 h-8 w-full border-0 border-b border-line bg-transparent px-2 text-sm outline-none"
          />
          <SelectEmpty className="flex items-center justify-between gap-2 py-1 pl-2 text-sm text-muted">
            No match
            <Button
              icon={<Plus />}
              onClick={() => {
                setOpen(false);
                setAdding(true);
              }}
            >
              New company
            </Button>
          </SelectEmpty>
          <SelectList className="max-h-60 overflow-y-auto outline-none data-[empty]:hidden">
            {list.map((c) => (
              <SelectItem key={c.id} value={c.id} className={item}>
                <Avatar name={c.name} />
                <span className="flex-1 truncate">{c.name}</span>
                <SelectItemIndicator className="flex">
                  <Check className="size-4 text-accent" />
                </SelectItemIndicator>
              </SelectItem>
            ))}
            <SelectItem value={ADD} className={cx(item, "text-ink-2")}>
              <Plus className="size-4 text-muted" />
              New company
            </SelectItem>
          </SelectList>
        </SelectContent>
      </Select>
      <Leaving>{adding && <CreateRecord what="companies" onClose={() => setAdding(false)} onMade={onPick} />}</Leaving>
    </>
  );
}

export function CreateRecord({
  what,
  companyId,
  onClose,
  onDone,
  onMade,
}: {
  what: Creatable;
  companyId?: string | undefined;
  onClose: () => void;
  /** Also runs after adding, to close the window this one was opened from. */
  onDone?: () => void;
  /** Takes the new record's id, and keeps the person where they are. */
  onMade?: (id: string) => void;
}) {
  const navigate = useNavigate();
  const form = useId();
  const [v, setV] = useState<Record<string, string | null>>({
    companyId: companyId ?? null,
    kind: "business",
    status: "lead",
    stage: "lead",
    size: "small",
  });
  const set = (key: string) => (value: string | null) => setV((now) => ({ ...now, [key]: value }));
  const text = (key: string) => ({
    value: v[key] ?? "",
    onChange: (e: { target: { value: string } }) => set(key)(e.target.value),
  });

  const create = useAct(
    async (values: Record<string, unknown>) => {
      const made = await createRecord({ data: { table: what, values } });
      // The person to talk to, typed on the same form, is saved as the company's first person.
      if (what === "companies" && v.contactName?.trim())
        await createRecord({
          data: {
            table: "people",
            values: {
              name: v.contactName.trim(),
              title: v.contactTitle ?? null,
              email: v.contactEmail ?? null,
              phone: v.contactPhone ?? null,
              companyId: made.id,
            },
          },
        });
      return made;
    },
    {
      done: `${TITLE[what].replace("New ", "").replace(/^./, (c) => c.toUpperCase())} added`,
      after: ({ id }) => {
        onClose();
        onDone?.();
        if (onMade) onMade(id);
        else if (what === "companies") void navigate({ to: "/app/companies/$id", params: { id } });
      },
    },
  );

  const pick = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, v[k] ?? null]));
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    // This form can sit inside another one when it is stacked.
    e.stopPropagation();
    const values: Record<Creatable, () => Record<string, unknown>> = {
      companies: () =>
        pick(
          "name",
          "knownAs",
          "kind",
          "status",
          "website",
          "email",
          "phone",
          "address",
          "city",
          "introducedBy",
          "contactName",
        ),
      people: () => pick("name", "email", "phone", "title", "companyId"),
      deals: () => ({ ...pick("name", "companyId", "stage", "nextStep"), nextStepAt: fromDateInput(v.date ?? "") }),
      tasks: () => ({ ...pick("title", "companyId"), dueAt: fromDateInput(v.date ?? "") }),
      sites: () => ({ ...pick("name", "companyId"), slug: v.slug || (v.name ? slugFrom(v.name) : null) }),
      changeRequests: () => ({ ...pick("title", "companyId", "size"), detail: v.detail ?? "" }),
    };
    create.mutate(values[what]());
  };

  const date = (
    <DatePick
      plain
      label="Day"
      value={fromDateInput(v.date ?? "")}
      onPick={(next) => set("date")(next ? dateInput(next) : null)}
    />
  );
  const company = (
    <Field label="Company" error={create.problem("companyId")}>
      <CompanyPicker value={v.companyId ?? null} onPick={set("companyId")} />
    </Field>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={TITLE[what]}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look="primary"
            type="submit"
            form={form}
            busy={create.isPending}
            disabled={what === "changeRequests" && !v.companyId}
          >
            Add
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        {what !== "tasks" && what !== "changeRequests" && (
          <Field label="Name" error={create.problem("name")}>
            {/* oxlint-disable-next-line jsx-a11y/no-autofocus */}
            <Input required autoFocus {...text("name")} />
          </Field>
        )}
        {(what === "tasks" || what === "changeRequests") && (
          <Field label={what === "tasks" ? "What needs doing?" : "What should change?"} error={create.problem("title")}>
            {/* oxlint-disable-next-line jsx-a11y/no-autofocus */}
            <Input required autoFocus {...text("title")} />
          </Field>
        )}
        {what === "companies" && (
          <>
            <Field label="Known as" error={create.problem("knownAs")}>
              <Input placeholder="A short name, if the full one is long" {...text("knownAs")} />
            </Field>
            <p className="-mt-2 text-xs text-muted">
              Used in emails, and it becomes their site's folder and preview address.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Type" error={create.problem("kind")}>
                <Pick plain label="Type" value={v.kind ?? null} options={COMPANY_KIND} onPick={set("kind")} />
              </Field>
              <Field label="Status" error={create.problem("status")}>
                <Pick plain label="Status" value={v.status ?? null} options={COMPANY_STATUS} onPick={set("status")} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Website" error={create.problem("website")}>
                <Input {...text("website")} />
              </Field>
              <Field label="City" error={create.problem("city")}>
                <Input {...text("city")} />
              </Field>
              <Field label="Email" error={create.problem("email")}>
                <Input type="email" {...text("email")} />
              </Field>
              <Field label="Phone" error={create.problem("phone")}>
                <Input type="tel" {...text("phone")} />
              </Field>
            </div>
            <Field label="Address" error={create.problem("address")}>
              <Input {...text("address")} />
            </Field>
            <Field label="Introduced by" error={create.problem("introducedBy")}>
              <Input {...text("introducedBy")} />
            </Field>
            <fieldset className="space-y-4 border-t border-line pt-4">
              <legend className="sr-only">Who to talk to</legend>
              <p className="text-sm font-medium">Who to talk to, if you know</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Their name" error={create.problem("contactName")}>
                  <Input {...text("contactName")} />
                </Field>
                <Field label="Role">
                  <Input placeholder="Owner, office manager" {...text("contactTitle")} />
                </Field>
                <Field label="Their email">
                  <Input type="email" {...text("contactEmail")} />
                </Field>
                <Field label="Their phone">
                  <Input type="tel" {...text("contactPhone")} />
                </Field>
              </div>
            </fieldset>
          </>
        )}
        {what === "people" && (
          <>
            {company}
            <Field label="Role" error={create.problem("title")}>
              <Input {...text("title")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" error={create.problem("email")}>
                <Input type="email" {...text("email")} />
              </Field>
              <Field label="Phone" error={create.problem("phone")}>
                <Input type="tel" {...text("phone")} />
              </Field>
            </div>
          </>
        )}
        {what === "deals" && (
          <>
            {company}
            <Field label="Stage" error={create.problem("stage")}>
              <Pick plain label="Stage" value={v.stage ?? null} options={STAGES} onPick={set("stage")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Next step" error={create.problem("nextStep")}>
                <Input {...text("nextStep")} />
              </Field>
              <Field label="When" error={create.problem("nextStepAt")}>
                {date}
              </Field>
            </div>
          </>
        )}
        {what === "tasks" && (
          <>
            {company}
            <Field label="Due" error={create.problem("dueAt")}>
              {date}
            </Field>
          </>
        )}
        {what === "sites" && (
          <>
            {company}
            <Field
              label="Preview address"
              hint={`${v.slug || (v.name ? slugFrom(v.name) : "name")}.morgannstovold.com`}
              error={create.problem("slug")}
            >
              <Input placeholder={v.name ? slugFrom(v.name) : ""} {...text("slug")} />
            </Field>
          </>
        )}
        {what === "changeRequests" && (
          <>
            {company}
            <Field label="Details" error={create.problem("detail")}>
              <Textarea rows={4} {...text("detail")} />
            </Field>
            <Field label="Size" error={create.problem("size")}>
              <Pick plain label="Size" value={v.size ?? null} options={CHANGE_SIZE} onPick={set("size")} />
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
}
