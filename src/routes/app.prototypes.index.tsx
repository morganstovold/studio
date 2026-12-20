import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Building2,
  CalendarDays,
  CircleDollarSign,
  CircleDot,
  Layers,
  PanelsTopLeft,
  Plus,
  Scale,
  TextAlignStart,
} from "lucide-react";
import { useState } from "react";

import { CompanyPicker } from "~/components/create.tsx";
import { MakePrototype, PrototypeJudged, PrototypeState } from "~/components/prototype.tsx";
import { Top } from "~/components/shell.tsx";
import { None, Table } from "~/components/table.tsx";
import { Avatar, Button, ButtonLink, Empty, Failed, Field, Leaving, Loading, Modal } from "~/components/ui.tsx";
import { ago, money } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/prototypes/")({ component: PrototypesPage });

function PrototypesPage() {
  const navigate = useNavigate();
  const list = useQuery(load.prototypes);
  const settings = useQuery(load.settings);
  const [adding, setAdding] = useState(false);
  const ready = !!settings.data?.claude;
  return (
    <>
      <Top icon={<PanelsTopLeft />} title="Prototypes">
        {ready && (
          <Button look="primary" icon={<Plus />} onClick={() => setAdding(true)}>
            New prototype
          </Button>
        )}
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data || !settings.data ? (
        <Loading />
      ) : (
        <Table
          rows={list.data}
          noun="prototypes"
          search={(p) => p.companyName}
          onOpen={(p) => void navigate({ to: "/app/prototypes/$id", params: { id: p.id } })}
          empty={
            <Empty
              icon={<PanelsTopLeft />}
              title="Show them what they could have"
              action={
                ready ? (
                  <ButtonLink look="primary" to="/app/leads">
                    Pick a lead
                  </ButtonLink>
                ) : (
                  <ButtonLink look="primary" to="/app/settings" search={{ tab: "connections" }}>
                    Connect Claude
                  </ButtonLink>
                )
              }
            >
              Claude reads a company&apos;s current website, then designs a new home page with their own words, colors
              and photos. Nobody sees it until you share it.
            </Empty>
          }
          columns={[
            {
              key: "company",
              label: "Company",
              icon: <Building2 />,
              width: 260,
              sort: (p) => p.companyName,
              cell: (p) => (
                <Link to="/app/prototypes/$id" params={{ id: p.id }} className="flex items-center gap-2 font-medium">
                  <Avatar name={p.companyName} />
                  <span className="truncate">{p.companyName}</span>
                </Link>
              ),
            },
            { key: "state", label: "Status", icon: <CircleDot />, width: 170, cell: (p) => <PrototypeState p={p} /> },
            {
              key: "judged",
              label: "Judges",
              icon: <Scale />,
              width: 200,
              sort: (p) => (p.passed === null ? -1 : p.passed),
              cell: (p) => <PrototypeJudged p={p} />,
            },
            {
              key: "version",
              label: "Version",
              icon: <Layers />,
              width: 100,
              right: true,
              sort: (p) => p.newest ?? 0,
              cell: (p) => p.newest ?? <None />,
            },
            {
              key: "summary",
              label: "Design",
              icon: <TextAlignStart />,
              width: 380,
              cell: (p) => p.summary || <None />,
            },
            {
              key: "updated",
              label: "Changed",
              icon: <CalendarDays />,
              width: 130,
              sort: (p) => p.updatedAt,
              cell: (p) => ago(p.updatedAt),
            },
            {
              key: "cost",
              label: "Claude cost",
              icon: <CircleDollarSign />,
              width: 120,
              right: true,
              sort: (p) => p.cents,
              cell: (p) => (p.cents ? money(Math.round(p.cents)) : <None />),
            },
          ]}
        />
      )}
      <Leaving>{adding && <NewPrototype onClose={() => setAdding(false)} />}</Leaving>
    </>
  );
}

function NewPrototype({ onClose }: { onClose: () => void }) {
  const [companyId, setCompanyId] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title="New prototype"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <MakePrototype look="primary" from={{ companyId: companyId ?? "" }} disabled={!companyId}>
            Continue
          </MakePrototype>
        </>
      }
    >
      <Field label="Company">
        <CompanyPicker value={companyId} onPick={setCompanyId} />
      </Field>
    </Modal>
  );
}
