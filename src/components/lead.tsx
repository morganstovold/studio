import { useQueryClient } from "@tanstack/react-query";
import {
  CircleCheck,
  CircleX,
  ExternalLink,
  Globe,
  Plus,
  RotateCcw,
  ScanSearch,
  Search,
  ThumbsDown,
} from "lucide-react";

import { hostOf } from "~/lib/format.ts";
import { categoryOf, FIT, isQuiet, score, SIZE_LABEL, sizeFrom, websiteLook } from "~/lib/score.ts";
import { hostingNow } from "~/lib/signals.ts";
import { addressOf } from "~/lib/slugs.ts";
import { auditProspect, discoverProspect, queueProspects, type listProspects, updateProspect } from "~/server/fns.ts";

import { MakePrototype } from "./prototype.tsx";
import { Button, ButtonLink, cx, Editable, Tag, toast, useAct } from "./ui.tsx";

export type Lead = Awaited<ReturnType<typeof listProspects>>["rows"][number];

export function Score({ value }: { value: number }) {
  return (
    <span
      className={cx(
        "inline-flex h-[22px] min-w-8 items-center justify-center rounded-md px-1.5 text-xs font-semibold tabular-nums",
        value >= 75
          ? "bg-green-bg text-green-fg"
          : value >= 55
            ? "bg-amber-bg text-amber-fg"
            : "bg-gray-bg text-gray-fg",
      )}
    >
      {value}
    </span>
  );
}

export const websiteUrl = (url: string) => (/^https?:/i.test(url) ? url : `https://${url}`);

/** What we know about one lead: contact details, the score and its reasons, and the website check. */
export function LeadFacts({
  lead,
  claude,
  inCompany,
}: {
  lead: Lead;
  claude: boolean;
  /**
   * Shown on the company's own page: a link to it would lead nowhere, and who to write to is kept on the company,
   * so only the score, the website grade and where the lead came from are left.
   */
  inCompany?: boolean;
}) {
  const s = score(lead);
  const queries = useQueryClient();
  const save = useAct((values: Record<string, unknown>) => updateProspect({ data: { id: lead.id, values } }));
  const check = useAct((review: boolean) => auditProspect({ data: { id: lead.id, review } }), {
    done: "Website graded",
  });
  const look = useAct(() => discoverProspect({ data: { id: lead.id } }), {
    after: ({ note }) => toast(note || "Search finished"),
  });
  const queue = useAct(() => queueProspects({ data: { ids: [lead.id] } }), {
    done: "Added to outreach",
    after: () => void queries.invalidateQueries(),
  });
  const text = (key: "email" | "phone" | "contactName" | "introducedBy", label: string) => (
    <div className="grid grid-cols-[7rem_1fr] items-center gap-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0">
        <Editable label={label} value={lead[key]} onSave={(value) => save.mutate({ [key]: value || null })} />
      </dd>
    </div>
  );
  const site = websiteLook(lead);
  const signs = lead.audit?.loads ? (lead.audit.dated?.signs ?? []) : [];
  const size = sizeFrom(lead);
  const unfit = lead.fit !== "good" && lead.fit !== "unsure" ? FIT.find((f) => f.value === lead.fit) : undefined;
  const google = `https://www.google.com/search?q=${encodeURIComponent(`${lead.name} ${lead.city ?? ""} ${lead.state ?? ""}`)}`;
  return (
    <div className="space-y-6">
      <div className={cx("flex flex-wrap gap-2", inCompany && "hidden")}>
        {claude && lead.status !== "not_now" && (
          <MakePrototype from={{ leadId: lead.id }}>{lead.companyId ? "Prototype" : "Make a prototype"}</MakePrototype>
        )}
        {lead.status === "new" && (
          <Button look="primary" icon={<Plus />} busy={queue.isPending} onClick={() => queue.mutate(undefined)}>
            Add to outreach
          </Button>
        )}
        {lead.status === "new" && (
          <Button icon={<ThumbsDown />} onClick={() => save.mutate({ status: "not_now" })}>
            Not a fit
          </Button>
        )}
        {lead.status === "not_now" && !lead.companyId && (
          <Button icon={<RotateCcw />} onClick={() => save.mutate({ status: "new" })}>
            Put back
          </Button>
        )}
        {lead.status === "company" && <Tag tone="green">A company</Tag>}
        {lead.companyId && !inCompany && (
          <ButtonLink to={`/app/companies/${addressOf(lead.companyId)}`}>Open company</ButtonLink>
        )}
      </div>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          Score <Score value={s.total} />
          {unfit && <Tag>{unfit.label}</Tag>}
          {isQuiet(lead) && <Tag tone="amber">Check they’re open</Tag>}
        </h3>
        <ul className="space-y-3">
          {s.parts.map((p) => (
            <li key={p.label} className="text-sm">
              <div className="flex justify-between gap-2">
                <span>{p.label}</span>
                <span className="text-muted tabular-nums">
                  {p.points} of {p.of}
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-gray-bg">
                <div
                  className={cx("h-full rounded-full", p.known ? "bg-accent" : "bg-muted/50")}
                  style={{ width: `${(p.points / p.of) * 100}%` }}
                />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">{p.why}</p>
            </li>
          ))}
        </ul>
        {s.extras.map((e) => (
          <div key={e.label} className="mt-3 text-sm">
            <div className="flex justify-between gap-2">
              <span>{e.label}</span>
              <span className="font-medium text-green-fg tabular-nums">+{e.points}</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{e.why}</p>
          </div>
        ))}
        {s.complete < 100 && (
          <p className="mt-3 text-xs text-muted">Based on {s.complete}% of the facts. Gray bars are guesses.</p>
        )}
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          Website {(lead.audit || lead.websiteStatus === "none") && <Tag tone={site.tone}>{site.label}</Tag>}
        </h3>
        <div className="flex items-center gap-2 text-sm">
          <Globe className="size-3.5 text-muted" />
          <div className="min-w-0 flex-1">
            <Editable
              label="Website"
              value={lead.website}
              show={hostOf(lead.website)}
              placeholder={lead.websiteStatus === "none" ? "No website found" : "Add the address"}
              onSave={(website) => save.mutate({ website: website || null })}
            />
          </div>
          {lead.website && (
            <a
              href={websiteUrl(lead.website)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open website"
              className="text-muted hover:text-ink"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {lead.website && (
            <Button icon={<ScanSearch />} busy={check.isPending} onClick={() => check.mutate(false)}>
              {lead.audit ? "Grade again" : "Grade website"}
            </Button>
          )}
          {!lead.website && claude && (
            <Button icon={<Search />} busy={look.isPending} onClick={() => look.mutate(undefined)}>
              Find with Claude
            </Button>
          )}
          {!lead.website && (
            <ButtonLink newTab href={google} icon={<ExternalLink />}>
              Search Google
            </ButtonLink>
          )}
          {!lead.website && lead.websiteStatus !== "none" && (
            <Button look="ghost" onClick={() => save.mutate({ websiteStatus: "none" })}>
              They have none
            </Button>
          )}
        </div>
        {lead.checkNote && <p className="mt-2 text-sm text-muted">{lead.checkNote}</p>}
        {lead.audit && (
          <>
            {signs.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-4 text-sm text-ink-2">
                {signs.map((sign) => (
                  <li key={sign}>{sign}</li>
                ))}
              </ul>
            )}
            {lead.audit.review && (
              <div className="mt-3 rounded-lg bg-sunken p-3 text-sm leading-relaxed">
                <p>{lead.audit.review.summary}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-ink-2">
                  {lead.audit.review.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            <ul className="mt-3 space-y-2">
              {lead.audit.checks.map((c) => (
                <li key={c.key} className="flex gap-2 text-sm">
                  {c.ok ? (
                    <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-green-fg" />
                  ) : (
                    <CircleX className="mt-0.5 size-3.5 shrink-0 text-red-fg" />
                  )}
                  <span>
                    <span className="font-medium">{c.label}</span> <span className="text-muted">{c.note}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* Once it is a company, who to write to is kept there, so there is one email address and not two. */}
      <section className={inCompany || lead.status === "company" ? "hidden" : undefined}>
        <h3 className="mb-2 text-sm font-semibold">Contact</h3>
        <dl className="space-y-0.5">
          {text("contactName", "Person")}
          {text("email", "Email")}
          {text("phone", "Phone")}
          {text("introducedBy", "Introduced by")}
        </dl>
      </section>

      <section className={inCompany ? "hidden" : undefined}>
        <h3 className="mb-2 text-sm font-semibold">On file</h3>
        <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1.5 text-sm">
          <dt className="text-muted">Category</dt>
          <dd>{categoryOf(lead) ? <Tag>{categoryOf(lead)}</Tag> : "Unknown"}</dd>
          {size && (
            <>
              <dt className="text-muted">Size</dt>
              <dd>{SIZE_LABEL[size]}</dd>
            </>
          )}
          {lead.audit?.signals?.madeBy && (
            <>
              <dt className="text-muted">Website by</dt>
              <dd>{lead.audit.signals.madeBy}</dd>
            </>
          )}
          {hostingNow(lead.audit?.signals?.platform) && (
            <>
              <dt className="text-muted">Runs on</dt>
              <dd>{hostingNow(lead.audit?.signals?.platform)}</dd>
            </>
          )}
          {lead.ein && (
            <>
              <dt className="text-muted">Revenue</dt>
              <dd>{lead.revenue === null ? "Not reported" : `$${lead.revenue.toLocaleString("en-US")}`}</dd>
              <dt className="text-muted">Assets</dt>
              <dd>{lead.assets === null ? "Not reported" : `$${lead.assets.toLocaleString("en-US")}`}</dd>
            </>
          )}
          <dt className="text-muted">Address</dt>
          <dd>{lead.address ?? lead.city ?? "Unknown"}</dd>
          {lead.placeId && (
            <>
              <dt className="text-muted">Source</dt>
              <dd>
                <a
                  href="https://overturemaps.org"
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent hover:underline"
                >
                  Overture Maps
                </a>
              </dd>
            </>
          )}
          {lead.ein && (
            <>
              <dt className="text-muted">IRS number</dt>
              <dd>
                <a
                  href={`https://projects.propublica.org/nonprofits/organizations/${lead.ein.replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent hover:underline"
                >
                  {lead.ein}
                </a>
              </dd>
            </>
          )}
        </dl>
      </section>
    </div>
  );
}
