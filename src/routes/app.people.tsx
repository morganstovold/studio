import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AtSign, Briefcase, Building2, Phone, Plus, Trash2, User, Users } from "lucide-react";
import { useState } from "react";

import { useDelete, useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import { None, Table } from "~/components/table.tsx";
import { Avatar, Button, Confirm, Editable, Empty, Failed, Loading } from "~/components/ui.tsx";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/people")({ component: PeoplePage });

function PeoplePage() {
  const { create } = useShell();
  const list = useQuery(load.people);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const update = useSave("people");
  const remove = useDelete("people", "Deleted", () => setSelected(new Set()));
  const save = (id: string, key: string) => (value: string) => update.mutate({ id, values: { [key]: value } });
  return (
    <>
      <Top icon={<Users />} title="People">
        <Button look="primary" icon={<Plus />} onClick={() => create("people")}>
          New person
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <Table
          rows={list.data}
          noun="people"
          search={(p) => `${p.name} ${p.email} ${p.companyName}`}
          selected={selected}
          onSelect={setSelected}
          actions={
            <Button look="danger" icon={<Trash2 />} onClick={() => setConfirm(true)}>
              Delete
            </Button>
          }
          empty={
            <Empty
              icon={<Users />}
              title="No people yet"
              action={
                <Button look="primary" onClick={() => create("people")}>
                  Add a person
                </Button>
              }
            >
              Add the people you talk to. Their emails are filed under their company.
            </Empty>
          }
          columns={[
            {
              key: "name",
              label: "Person",
              icon: <User />,
              width: 240,
              sort: (p) => p.name,
              cell: (p) => (
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <Avatar name={p.name} round />
                  <Editable label="Name" value={p.name} onSave={save(p.id, "name")} className="min-w-0 flex-1" />
                </span>
              ),
            },
            {
              key: "company",
              label: "Company",
              icon: <Building2 />,
              width: 230,
              sort: (p) => p.companyName,
              cell: (p) =>
                p.companyId ? (
                  <Link
                    to="/app/companies/$id"
                    params={{ id: p.companyId }}
                    className="flex items-center gap-2 hover:underline"
                  >
                    <Avatar name={p.companyName ?? ""} />
                    <span className="truncate">{p.companyName}</span>
                  </Link>
                ) : (
                  <None />
                ),
            },
            {
              key: "title",
              label: "Role",
              icon: <Briefcase />,
              width: 180,
              sort: (p) => p.title,
              cell: (p) => <Editable label="Role" value={p.title} onSave={save(p.id, "title")} />,
            },
            {
              key: "email",
              label: "Email",
              icon: <AtSign />,
              width: 250,
              sort: (p) => p.email,
              cell: (p) => <Editable label="Email" value={p.email} onSave={save(p.id, "email")} />,
            },
            {
              key: "phone",
              label: "Phone",
              icon: <Phone />,
              width: 160,
              cell: (p) => <Editable label="Phone" value={p.phone} onSave={save(p.id, "phone")} />,
            },
          ]}
        />
      )}
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Delete ${selected.size} ${selected.size === 1 ? "person" : "people"}?`}
        text="Their email conversations stay. This cannot be undone."
        action="Delete"
        onConfirm={() => remove.mutate([...selected])}
      />
    </>
  );
}
