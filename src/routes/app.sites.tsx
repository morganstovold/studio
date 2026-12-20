import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Building2, CircleDot, GitBranch, Globe, Hand, Link2, MessageSquareText, Plus } from "lucide-react";

import { useSave } from "~/components/records.ts";
import { Top, useShell } from "~/components/shell.tsx";
import { None, Table } from "~/components/table.tsx";
import { Avatar, Button, Empty, Failed, Loading, Pick, Tag } from "~/components/ui.tsx";
import { SITE_STATUS } from "~/lib/plans.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/sites")({ component: SitesPage });

function SitesPage() {
  const { create } = useShell();
  const navigate = useNavigate();
  const list = useQuery(load.sites);
  const update = useSave("sites");
  return (
    <>
      <Top icon={<Globe />} title="Sites">
        <Button look="primary" icon={<Plus />} onClick={() => create("sites")}>
          New site
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <Table
          rows={list.data}
          noun="sites"
          search={(s) => `${s.name} ${s.companyName} ${s.domain}`}
          filters={[{ label: "Status", options: SITE_STATUS, of: (s) => s.status }]}
          onOpen={(s) =>
            s.companyId &&
            void navigate({ to: "/app/companies/$id", params: { id: s.companyId }, search: { tab: "site" } })
          }
          empty={
            <Empty
              icon={<Globe />}
              title="No sites yet"
              action={
                <Button look="primary" onClick={() => create("sites")}>
                  Add a site
                </Button>
              }
            >
              Every client site lives here with its address, code and forms.
            </Empty>
          }
          columns={[
            {
              key: "name",
              label: "Site",
              icon: <Globe />,
              width: 250,
              sort: (s) => s.name,
              cell: (s) =>
                s.companyId ? (
                  <Link
                    to="/app/companies/$id"
                    params={{ id: s.companyId }}
                    search={{ tab: "site" }}
                    className="flex items-center gap-2 font-medium"
                  >
                    <Avatar name={s.name} />
                    <span className="truncate">{s.name}</span>
                  </Link>
                ) : (
                  <span className="flex items-center gap-2 font-medium">
                    <Avatar name={s.name} />
                    {s.name}
                  </span>
                ),
            },
            {
              key: "company",
              label: "Company",
              icon: <Building2 />,
              width: 200,
              sort: (s) => s.companyName,
              cell: (s) => s.companyName ?? <None />,
            },
            {
              key: "status",
              label: "Status",
              icon: <CircleDot />,
              width: 130,
              sort: (s) => SITE_STATUS.findIndex((o) => o.value === s.status),
              cell: (s) => (
                <Pick
                  label="Status"
                  value={s.status}
                  options={SITE_STATUS}
                  onPick={(status) => update.mutate({ id: s.id, values: { status } })}
                />
              ),
            },
            {
              key: "address",
              label: "Address",
              icon: <Link2 />,
              width: 260,
              cell: (s) => s.domain ?? (s.slug ? `${s.slug}.morgannstovold.com` : <None />),
            },
            {
              key: "repo",
              label: "Code",
              icon: <GitBranch />,
              width: 220,
              cell: (s) =>
                s.repo ? (
                  <a
                    href={`https://github.com/${s.repo}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-accent hover:underline"
                  >
                    {s.repo}
                  </a>
                ) : (
                  <None />
                ),
            },
            {
              key: "hand",
              label: "By hand",
              icon: <Hand />,
              width: 110,
              cell: (s) => (s.byHand ? <Tag tone="amber">By hand</Tag> : <None />),
            },
            {
              key: "forms",
              label: "Form messages",
              icon: <MessageSquareText />,
              width: 140,
              right: true,
              sort: (s) => s.forms,
              cell: (s) => s.forms || <None />,
            },
          ]}
        />
      )}
    </>
  );
}
