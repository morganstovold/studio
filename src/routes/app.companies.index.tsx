import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Banknote,
  Building2,
  CircleDot,
  Clock,
  Globe,
  Layers,
  ListTodo,
  MapPin,
  Plus,
  SquareKanban,
  Tag as TagIcon,
  Trash2,
  Users,
} from "lucide-react";
import { useState } from "react";

import { useDelete, useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import { None, Table } from "~/components/table.tsx";
import { Avatar, Button, Confirm, Empty, Failed, Loading, Pick, Tag } from "~/components/ui.tsx";
import { ago, compactDollars, day, hostOf, mid } from "~/lib/format.ts";
import { COMPANY_KIND, COMPANY_STATUS, optionOf, STAGES } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";

const NEXT = [
  { value: "todo", label: "To do", tone: "amber" },
  { value: "waiting", label: "Waiting", tone: "gray" },
  { value: "aside", label: "Set aside", tone: "gray" },
] as const;

export const Route = createFileRoute("/app/companies/")({ component: CompaniesPage });

function CompaniesPage() {
  const navigate = useNavigate();
  const { create } = useShell();
  const list = useQuery(load.companies);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const update = useSave("companies");
  const remove = useDelete("companies", "Deleted", () => setSelected(new Set()));
  return (
    <>
      <Top icon={<Building2 />} title="Companies">
        <Button look="primary" icon={<Plus />} onClick={() => create("companies")}>
          New company
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <Table
          rows={list.data}
          noun="companies"
          search={(c) => `${c.name} ${c.city} ${c.website}`}
          selected={selected}
          onSelect={setSelected}
          actions={
            <Button look="danger" icon={<Trash2 />} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          }
          onOpen={(c) => void navigate({ to: "/app/companies/$id", params: { id: c.id } })}
          // What is yours to do comes first, then who you are waiting on. Equal ones stay in name order.
          start={{ key: "next", down: false }}
          filters={[
            { label: "Next step", options: NEXT, of: (c) => c.next?.kind ?? null },
            { label: "Status", options: COMPANY_STATUS, of: (c) => c.status },
            { label: "Type", options: COMPANY_KIND, of: (c) => c.kind },
            { label: "Stage", options: STAGES, of: (c) => c.stage },
          ]}
          empty={
            <Empty
              icon={<Building2 />}
              title="No companies yet"
              action={
                <Button look="primary" onClick={() => create("companies")}>
                  Add a company
                </Button>
              }
            >
              Add one you know, or pick leads in the lead finder and they will appear here.
            </Empty>
          }
          columns={[
            {
              key: "name",
              label: "Company",
              icon: <Building2 />,
              width: 280,
              sort: (c) => c.name,
              cell: (c) => (
                <Link
                  to="/app/companies/$id"
                  params={{ id: c.id }}
                  className="flex min-w-0 items-center gap-2 font-medium"
                >
                  <Avatar name={c.name} />
                  <span className="truncate group-hover:underline group-hover:decoration-line-2 group-hover:underline-offset-3">
                    {c.name}
                  </span>
                </Link>
              ),
            },
            {
              key: "next",
              label: "Next step",
              icon: <ListTodo />,
              width: 250,
              // Ready to send first, then what needs a design or an address, then who you are waiting on (soonest first),
              // then companies not in outreach, then the ones set aside.
              sort: (c) => (c.next ? c.next.rank + (c.next.at ?? 0) / 1e14 : 6),
              cell: (c) =>
                !c.next ? (
                  <None />
                ) : c.next.kind === "todo" ? (
                  <Link to="/app/companies/$id" params={{ id: c.id }}>
                    <Tag tone="amber">{c.next.label}</Tag>
                  </Link>
                ) : (
                  <span className="text-muted">
                    {c.next.label}
                    {c.next.at ? `, until ${mid(day(c.next.at))}` : ""}
                  </span>
                ),
            },
            {
              key: "status",
              label: "Status",
              icon: <CircleDot />,
              width: 130,
              sort: (c) => c.status,
              cell: (c) => (
                <Pick
                  label="Status"
                  value={c.status}
                  options={COMPANY_STATUS}
                  onPick={(status) => update.mutate({ id: c.id, values: { status } })}
                />
              ),
            },
            {
              key: "stage",
              label: "Deal stage",
              icon: <SquareKanban />,
              width: 140,
              sort: (c) => STAGES.findIndex((s) => s.value === c.stage),
              cell: (c) =>
                c.stage ? <Tag tone={optionOf(STAGES, c.stage).tone}>{optionOf(STAGES, c.stage).label}</Tag> : <None />,
            },
            {
              key: "website",
              label: "Website",
              icon: <Globe />,
              width: 190,
              sort: (c) => hostOf(c.website),
              cell: (c) =>
                c.website ? (
                  <a
                    href={/^https?:/.test(c.website) ? c.website : `https://${c.website}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-accent hover:underline"
                  >
                    {hostOf(c.website)}
                  </a>
                ) : (
                  <None />
                ),
            },
            {
              key: "category",
              label: "Category",
              icon: <Layers />,
              width: 170,
              sort: (c) => c.category,
              cell: (c) => c.category ?? <None />,
            },
            {
              key: "kind",
              label: "Type",
              icon: <TagIcon />,
              width: 110,
              sort: (c) => c.kind,
              cell: (c) => <Tag tone={optionOf(COMPANY_KIND, c.kind).tone}>{optionOf(COMPANY_KIND, c.kind).label}</Tag>,
            },
            {
              key: "city",
              label: "City",
              icon: <MapPin />,
              width: 130,
              sort: (c) => c.city,
              cell: (c) => c.city ?? <None />,
            },
            {
              key: "revenue",
              label: "Revenue",
              icon: <Banknote />,
              width: 110,
              right: true,
              sort: (c) => c.revenue,
              cell: (c) => (c.revenue ? compactDollars(c.revenue) : <None />),
            },
            {
              key: "people",
              label: "People",
              icon: <Users />,
              width: 90,
              right: true,
              sort: (c) => c.people,
              cell: (c) => c.people || <None />,
            },
            {
              key: "last",
              label: "Last activity",
              icon: <Clock />,
              width: 130,
              sort: (c) => c.lastAt,
              cell: (c) => (c.lastAt ? <span className="text-muted">{ago(c.lastAt)}</span> : <None />),
            },
          ]}
        />
      )}
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Delete ${selected.size} ${selected.size === 1 ? "company" : "companies"}?`}
        text="Their deals, notes, tasks, sites, prototypes and timeline are deleted too. This cannot be undone."
        action="Delete"
        onConfirm={() => remove.mutate([...selected])}
      />
    </>
  );
}
