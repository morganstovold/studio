import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Inbox, PenLine, RefreshCw } from "lucide-react";
import { useState } from "react";
import { z } from "zod";

import { FindCompany, ThreadView } from "~/components/mail.tsx";
import { Top } from "~/components/shell.tsx";
import {
  Avatar,
  Button,
  ButtonLink,
  cx,
  Empty,
  Failed,
  Leaving,
  Loading,
  Segmented,
  TextButton,
  useAct,
} from "~/components/ui.tsx";
import { ago } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { syncMail } from "~/server/fns.ts";

export const Route = createFileRoute("/app/inbox")({
  validateSearch: z.object({ thread: z.string().optional() }),
  component: InboxPage,
});

const VIEWS = [
  { value: "reply", label: "Needs a reply" },
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "waiting", label: "Waiting" },
  { value: "unfiled", label: "Not filed" },
] as const;

function InboxPage() {
  const { thread } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("reply");
  const [compose, setCompose] = useState(false);
  const list = useQuery(load.threads);
  const sync = useAct(() => syncMail(), {
    done: (r) => (r.added ? `${r.added} new ${r.added === 1 ? "email" : "emails"}` : "No new email"),
  });
  const threads = (list.data?.threads ?? []).filter(
    (t) =>
      view === "all" ||
      (view === "reply"
        ? t.lastDirection === "in"
        : view === "unread"
          ? t.unread
          : view === "waiting"
            ? t.lastDirection === "out"
            : !t.companyId),
  );
  const connected = !!list.data?.gmail;
  return (
    <>
      <Top icon={<Inbox />} title="Inbox">
        {connected && (
          <>
            <Button
              aria-label="Check for new email"
              icon={<RefreshCw />}
              busy={sync.isPending}
              onClick={() => sync.mutate(undefined)}
            />
            <Button look="primary" icon={<PenLine />} onClick={() => setCompose(true)}>
              New email
            </Button>
          </>
        )}
      </Top>
      {list.isError ? (
        <Failed error={list.error} />
      ) : !list.data ? (
        <Loading />
      ) : !connected && list.data.threads.length === 0 ? (
        <Empty
          icon={<Inbox />}
          title="Connect your email"
          action={
            <ButtonLink look="primary" to="/app/settings" search={{ tab: "connections" }}>
              Connect Gmail
            </ButtonLink>
          }
        >
          Emails with people in Studio show up here and on their company. Personal email is never copied.
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className={cx("flex w-full shrink-0 flex-col border-r border-line md:w-104", thread && "max-md:hidden")}>
            <div className="flex h-12 shrink-0 items-center scrollbar-none overflow-x-auto border-b border-line px-3">
              <Segmented label="Emails" value={view} onPick={setView} options={VIEWS} />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {threads.map((t) => (
                <li key={t.id}>
                  <Link
                    to="/app/inbox"
                    search={{ thread: t.id }}
                    className={cx(
                      "flex gap-3 border-b border-line px-4 py-3.5",
                      t.id === thread ? "bg-accent-soft" : "hover:bg-sunken",
                    )}
                  >
                    <Avatar name={t.companyName ?? t.subject} size={24} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="flex items-center gap-2">
                        <span className={cx("min-w-0 flex-1 truncate", t.unread ? "font-semibold" : "font-medium")}>
                          {t.companyName ?? "Not filed"}
                        </span>
                        <span className="text-xs text-muted">{ago(t.lastAt)}</span>
                        {t.unread && (
                          <span className="size-2 rounded-full bg-accent">
                            <span className="sr-only">Unread</span>
                          </span>
                        )}
                      </span>
                      <span className={cx("block truncate", t.unread && "font-medium")}>
                        {t.subject || "No subject"}
                      </span>
                      <span className="block truncate text-muted">
                        {t.lastDirection === "out" && "You: "}
                        {t.snippet}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
              {threads.length === 0 && <li className="p-8 text-center text-sm text-muted">Nothing here.</li>}
            </ul>
          </div>
          {thread ? (
            <div className="flex min-w-0 flex-1 flex-col">
              <TextButton
                icon={<ArrowLeft />}
                className="w-fit px-4 pt-3 text-sm md:hidden"
                onClick={() => void navigate({ search: {} })}
              >
                All email
              </TextButton>
              <ThreadView id={thread} />
            </div>
          ) : (
            <div className="flex-1 max-md:hidden">
              <Empty icon={<Inbox />} title="Pick a conversation" />
            </div>
          )}
        </div>
      )}
      <Leaving>{compose && <FindCompany onClose={() => setCompose(false)} />}</Leaving>
    </>
  );
}
