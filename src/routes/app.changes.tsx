import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, CircleDot, Clock, Plus, Ruler, Wrench } from "lucide-react";

import { useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import { Table } from "~/components/table.tsx";
import { Avatar, Button, Empty, Failed, Loading, Pick } from "~/components/ui.tsx";
import { ago } from "~/lib/format.ts";
import { CHANGE_SIZE, CHANGE_STATUS } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/changes")({ component: ChangesPage });

function ChangesPage() {
  const { create } = useShell();
  const list = useQuery(load.changes);
  const update = useSave("changeRequests");
  return (
    <>
      <Top icon={<Wrench />} title="Change requests">
        <Button look="primary" icon={<Plus />} onClick={() => create("changeRequests")}>
          New request
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <Table
          rows={list.data}
          noun="requests"
          search={(c) => `${c.title} ${c.companyName}`}
          start={{ key: "status", down: false }}
          filters={[
            { label: "Status", options: CHANGE_STATUS, of: (c) => c.status },
            { label: "Size", options: CHANGE_SIZE, of: (c) => c.size },
          ]}
          empty={
            <Empty icon={<Wrench />} title="No change requests">
              Clients send them from their client page. You can also turn an email into one.
            </Empty>
          }
          columns={[
            {
              key: "title",
              label: "Request",
              icon: <Wrench />,
              width: 380,
              sort: (c) => c.title,
              cell: (c) => (
                <Link
                  to="/app/companies/$id"
                  params={{ id: c.companyId }}
                  search={{ tab: "site" }}
                  className="block truncate font-medium hover:underline"
                  title={c.detail}
                >
                  {c.title}
                </Link>
              ),
            },
            {
              key: "company",
              label: "Company",
              icon: <Building2 />,
              width: 230,
              sort: (c) => c.companyName,
              cell: (c) => (
                <span className="flex items-center gap-2">
                  <Avatar name={c.companyName} />
                  <span className="truncate">{c.companyName}</span>
                </span>
              ),
            },
            {
              key: "status",
              label: "Status",
              icon: <CircleDot />,
              width: 130,
              sort: (c) => CHANGE_STATUS.findIndex((o) => o.value === c.status),
              cell: (c) => (
                <Pick
                  label="Status"
                  value={c.status}
                  options={CHANGE_STATUS}
                  onPick={(status) => update.mutate({ id: c.id, values: { status } })}
                />
              ),
            },
            {
              key: "size",
              label: "Size",
              icon: <Ruler />,
              width: 140,
              sort: (c) => c.size,
              cell: (c) => (
                <Pick
                  label="Size"
                  value={c.size}
                  options={CHANGE_SIZE}
                  onPick={(size) => update.mutate({ id: c.id, values: { size } })}
                />
              ),
            },
            {
              key: "created",
              label: "Asked",
              icon: <Clock />,
              width: 130,
              sort: (c) => c.createdAt,
              cell: (c) => <span className="text-muted">{ago(c.createdAt)}</span>,
            },
          ]}
        />
      )}
    </>
  );
}
