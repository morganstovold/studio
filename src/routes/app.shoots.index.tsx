import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Camera, Plus } from "lucide-react";
import { useState } from "react";

import { Top } from "~/components/shell.tsx";
import { NewShoot, ShootCards } from "~/components/shoots.tsx";
import { Button, Empty, Failed, Leaving, Loading, Segmented } from "~/components/ui.tsx";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/shoots/")({ component: ShootsPage });

const SHOW = [
  { value: "open", label: "Under way" },
  { value: "owed", label: "Photographer owed" },
  { value: "all", label: "All" },
] as const;

function ShootsPage() {
  const navigate = useNavigate();
  const list = useQuery(load.shoots);
  const [adding, setAdding] = useState(false);
  const [show, setShow] = useState<(typeof SHOW)[number]["value"]>("open");
  const open = (id: string) => void navigate({ to: "/app/shoots/$id", params: { id } });
  const rows = (list.data ?? []).filter((s) =>
    show === "all"
      ? true
      : show === "owed"
        ? s.status !== "cancelled" && s.feeCents > s.paid
        : s.status !== "used" && s.status !== "cancelled",
  );
  return (
    <>
      <Top icon={<Camera />} title="Photo shoots">
        <Button look="primary" icon={<Plus />} onClick={() => setAdding(true)}>
          New shoot
        </Button>
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty
          icon={<Camera />}
          title="No shoots yet"
          action={
            <Button look="primary" onClick={() => setAdding(true)}>
              Plan a shoot
            </Button>
          }
        >
          A shoot holds everything about one photographer's visit to one client: the brief, what you paid, what the
          client paid, and every photo as delivered.
        </Empty>
      ) : (
        <div className="overflow-y-auto p-4 md:p-6">
          <div className="mb-4">
            <Segmented label="Which shoots" value={show} options={SHOW} onPick={setShow} />
          </div>
          {rows.length ? <ShootCards rows={rows} showCompany /> : <p className="text-sm text-muted">Nothing here.</p>}
        </div>
      )}
      <Leaving>{adding && <NewShoot onClose={() => setAdding(false)} onMade={open} />}</Leaving>
    </>
  );
}
