import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  AtSign,
  BadgeCheck,
  Camera,
  CircleDollarSign,
  Download,
  FileCheck,
  MapPin,
  Phone,
  Plus,
  Trash2,
  User,
  Wallet,
} from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";

import { useDelete, useSave } from "~/components/records.ts";
import { Top } from "~/components/shell.tsx";
import { DayPick, dayWords } from "~/components/shoots.tsx";
import { None, Table } from "~/components/table.tsx";
import {
  Avatar,
  Button,
  ButtonLink,
  Confirm,
  Editable,
  Empty,
  Failed,
  Field,
  Input,
  Leaving,
  Loading,
  Modal,
  Pick,
  Tag,
  Textarea,
  useAct,
} from "~/components/ui.tsx";
import { money } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { formState, formThreshold, PAY_METHODS, STANDING } from "~/lib/shoots.ts";
import { createRecord } from "~/server/fns.ts";

export const Route = createFileRoute("/app/photographers")({ component: PhotographersPage });

function PhotographersPage() {
  const list = useQuery(load.photographers);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [adding, setAdding] = useState(false);
  const [papers, setPapers] = useState<string>();
  const update = useSave("photographers");
  const remove = useDelete("photographers", "Removed", () => setSelected(new Set()));
  const save = (id: string, key: string) => (value: string) => update.mutate({ id, values: { [key]: value || null } });
  const year = new Date().getFullYear();
  const one = list.data?.find((p) => p.id === papers);
  return (
    <>
      <Top icon={<Camera />} title="Photographers">
        <Button look="primary" icon={<Plus />} onClick={() => setAdding(true)}>
          New photographer
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <Table
          rows={list.data}
          noun="photographers"
          search={(p) => `${p.name} ${p.email} ${p.area}`}
          selected={selected}
          onSelect={setSelected}
          actions={
            <Button look="danger" icon={<Trash2 />} onClick={() => setConfirm(true)}>
              Remove
            </Button>
          }
          empty={
            <Empty
              icon={<Camera />}
              title="No photographers yet"
              action={
                <Button look="primary" onClick={() => setAdding(true)}>
                  Add a photographer
                </Button>
              }
            >
              The photographers you contract for clients' shoots: how to reach them, how they are paid, and whether
              their paperwork is in.
            </Empty>
          }
          columns={[
            {
              key: "name",
              label: "Photographer",
              icon: <User />,
              width: 220,
              sort: (p) => p.name,
              cell: (p) => (
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <Avatar name={p.name} round />
                  <Editable label="Name" value={p.name} onSave={save(p.id, "name")} className="min-w-0 flex-1" />
                </span>
              ),
            },
            {
              key: "standing",
              label: "Standing",
              icon: <BadgeCheck />,
              width: 150,
              sort: (p) => p.standing,
              cell: (p) => (
                <Pick
                  label="Standing"
                  value={p.standing}
                  options={STANDING}
                  onPick={(value) => update.mutate({ id: p.id, values: { standing: value } })}
                />
              ),
            },
            {
              key: "area",
              label: "Works in",
              icon: <MapPin />,
              width: 170,
              cell: (p) => <Editable label="Works in" value={p.area} onSave={save(p.id, "area")} />,
            },
            {
              key: "email",
              label: "Email",
              icon: <AtSign />,
              width: 220,
              cell: (p) => <Editable label="Email" value={p.email} onSave={save(p.id, "email")} />,
            },
            {
              key: "phone",
              label: "Phone",
              icon: <Phone />,
              width: 150,
              cell: (p) => <Editable label="Phone" value={p.phone} onSave={save(p.id, "phone")} />,
            },
            {
              key: "pay",
              label: "Paid by",
              icon: <Wallet />,
              width: 230,
              cell: (p) => (
                <span className="flex min-w-0 items-center gap-1.5">
                  <Pick
                    label="Paid by"
                    value={p.payBy}
                    options={PAY_METHODS}
                    onPick={(value) => update.mutate({ id: p.id, values: { payBy: value } })}
                  />
                  <Editable
                    label="Pay to"
                    placeholder="@name or number"
                    value={p.payTo}
                    onSave={save(p.id, "payTo")}
                    className="min-w-0 flex-1"
                  />
                </span>
              ),
            },
            {
              key: "paid",
              label: `Paid in ${year}`,
              icon: <CircleDollarSign />,
              width: 170,
              sort: (p) => p.paidThisYear,
              cell: (p) => {
                const form = formState(p.paidThisYear, year);
                return p.paidThisYear ? (
                  <span className="flex items-center gap-2 tabular-nums">
                    {money(p.paidThisYear)}
                    {form !== "clear" && <Tag tone={form === "due" ? "red" : "amber"}>1099</Tag>}
                  </span>
                ) : (
                  <None />
                );
              },
            },
            {
              key: "papers",
              label: "Paperwork",
              icon: <FileCheck />,
              width: 210,
              cell: (p) => (
                <button type="button" onClick={() => setPapers(p.id)} className="flex items-center gap-1.5 text-left">
                  <Tag tone={p.agreedOn ? "green" : "amber"}>{p.agreedOn ? "Agreement" : "No agreement"}</Tag>
                  <Tag tone={p.w9On ? "green" : formState(p.paidThisYear, year) === "clear" ? "gray" : "red"}>
                    {p.w9On ? "W-9" : "No W-9"}
                  </Tag>
                </button>
              ),
            },
          ]}
        />
      )}
      <Leaving>{adding && <NewPhotographer onClose={() => setAdding(false)} />}</Leaving>
      <Leaving>
        {one && (
          <Modal
            open
            onClose={() => setPapers(undefined)}
            title={one.name}
            footer={<Button onClick={() => setPapers(undefined)}>Done</Button>}
          >
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Signed your agreement" hint={one.agreedOn ? dayWords(one.agreedOn) : "Not yet"}>
                  <DayPick
                    past
                    label="Signed your agreement"
                    value={one.agreedOn}
                    onPick={(day) => update.mutate({ id: one.id, values: { agreedOn: day } })}
                  />
                </Field>
                <Field label="W-9 received" hint={one.w9On ? dayWords(one.w9On) : "Not yet"}>
                  <DayPick
                    past
                    label="W-9 received"
                    value={one.w9On}
                    onPick={(day) => update.mutate({ id: one.id, values: { w9On: day } })}
                  />
                </Field>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                Ask for a W-9 before the first job: it is one page and costs them nothing. A 1099-NEC is due only once
                you have paid one person {money(formThreshold(year))} or more in a year, by any means, cash included.
                Keep the signed forms yourself; Studio records only the day you got them.
              </p>
              <ButtonLink href={`/api/photographers/${one.id}/agreement.pdf`} icon={<Download />}>
                Agreement to sign
              </ButtonLink>
              <Field label="Portfolio">
                <Input
                  defaultValue={one.portfolio ?? ""}
                  placeholder="https://"
                  onBlur={(e) => update.mutate({ id: one.id, values: { portfolio: e.target.value || null } })}
                />
              </Field>
              <Field label="Rates">
                <Textarea
                  rows={2}
                  defaultValue={one.rates ?? ""}
                  placeholder="What they charge, in their words"
                  onBlur={(e) => update.mutate({ id: one.id, values: { rates: e.target.value || null } })}
                />
              </Field>
              <Field label="Notes">
                <Textarea
                  rows={3}
                  defaultValue={one.notes ?? ""}
                  onBlur={(e) => update.mutate({ id: one.id, values: { notes: e.target.value || null } })}
                />
              </Field>
              <p className="text-xs text-muted">
                {one.shoots} {one.shoots === 1 ? "shoot" : "shoots"} so far.
              </p>
            </div>
          </Modal>
        )}
      </Leaving>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Remove ${selected.size} ${selected.size === 1 ? "photographer" : "photographers"}?`}
        text="Their shoots and what you paid them stay on record. To stop booking someone without losing them, set their standing to no longer used instead."
        action="Remove"
        onConfirm={() => remove.mutate([...selected])}
      />
    </>
  );
}

function NewPhotographer({ onClose }: { onClose: () => void }) {
  const form = useId();
  const [v, setV] = useState<Record<string, string>>({});
  const text = (key: string) => ({
    value: v[key] ?? "",
    onChange: (e: { target: { value: string } }) => setV((now) => ({ ...now, [key]: e.target.value })),
  });
  const add = useAct(
    () =>
      createRecord({
        data: {
          table: "photographers",
          values: Object.fromEntries(
            ["name", "email", "phone", "area", "portfolio", "payBy", "payTo", "rates"].map((key) => [
              key,
              v[key]?.trim() || null,
            ]),
          ),
        },
      }),
    { done: "Photographer added", after: onClose },
  );
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    add.mutate(undefined);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="New photographer"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" type="submit" form={form} busy={add.isPending}>
            Add
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        <Field label="Name" error={add.problem("name")}>
          {/* oxlint-disable-next-line jsx-a11y/no-autofocus */}
          <Input required autoFocus {...text("name")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" error={add.problem("email")}>
            <Input type="email" {...text("email")} />
          </Field>
          <Field label="Phone" error={add.problem("phone")}>
            <Input type="tel" {...text("phone")} />
          </Field>
          <Field label="Works in" error={add.problem("area")}>
            <Input placeholder="Benicia and Vallejo" {...text("area")} />
          </Field>
          <Field label="Portfolio" error={add.problem("portfolio")}>
            <Input placeholder="https://" {...text("portfolio")} />
          </Field>
          <Field label="Paid by" error={add.problem("payBy")}>
            <Pick
              plain
              label="Paid by"
              value={v.payBy ?? null}
              options={PAY_METHODS}
              onPick={(value) => setV((now) => ({ ...now, payBy: value }))}
            />
          </Field>
          <Field label="Pay to" error={add.problem("payTo")}>
            <Input placeholder="@name or number" {...text("payTo")} />
          </Field>
        </div>
        <Field label="Rates" error={add.problem("rates")}>
          <Textarea rows={2} placeholder="What they charge, in their words" {...text("rates")} />
        </Field>
      </form>
    </Modal>
  );
}
