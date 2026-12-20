import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MessageSquareText } from "lucide-react";

import { Top } from "~/components/shell.tsx";
import { Avatar, Empty, Failed, Loading } from "~/components/ui.tsx";
import { ago, mid } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";

export const Route = createFileRoute("/app/forms")({ component: FormsPage });

function FormsPage() {
  const list = useQuery(load.forms);
  return (
    <>
      <Top icon={<MessageSquareText />} title="Form messages" />
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty icon={<MessageSquareText />} title="No messages yet">
          Messages from the contact forms on your client sites arrive here, and a copy is emailed to the client.
        </Empty>
      ) : (
        <ul className="overflow-y-auto">
          {list.data.map((m) => (
            <li key={m.id} className="flex gap-3 border-b border-line px-5 py-4 text-sm">
              <Avatar round size={28} name={m.name || "Visitor"} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{m.name || "No name"}</span>
                  {m.email && (
                    <a href={`mailto:${m.email}`} className="text-muted hover:underline">
                      {m.email}
                    </a>
                  )}
                  <span className="ml-auto text-xs text-muted">
                    {m.companyId ? (
                      <Link to="/app/companies/$id" params={{ id: m.companyId }} className="hover:underline">
                        {m.siteName}
                      </Link>
                    ) : (
                      m.siteName
                    )}
                    , {mid(ago(m.createdAt))}
                  </span>
                </p>
                <p className="mt-1 max-w-prose leading-relaxed break-words whitespace-pre-line text-ink-2">
                  {m.message}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
