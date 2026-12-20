import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { usePreference } from "@ui-sdk/react/preferences";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  Ban,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  FileSignature,
  Images,
  Mail,
  Palette,
  Plug,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { z } from "zod";

import { AgreementEditor } from "~/components/agreement.tsx";
import { Top } from "~/components/shell.tsx";
import { copy } from "~/components/site.tsx";
import {
  Button,
  ButtonLink,
  Confirm,
  cx,
  Failed,
  Field,
  Input,
  Leaving,
  Loading,
  Modal,
  Pick,
  Tag,
  toast,
  useAct,
} from "~/components/ui.tsx";
import { STARTER, valuesFor } from "~/lib/agreement.ts";
import { ago, day, mid } from "~/lib/format.ts";
import { load } from "~/lib/queries.ts";
import { theme } from "~/lib/theme.ts";
import {
  blockEmail,
  connectOpenverse,
  connectService,
  disconnectGmail,
  disconnectService,
  type getSettings,
  saveProfile,
  saveTemplate,
  listSenders,
  setSender,
} from "~/server/fns.ts";

const TABS = [
  ["studio", "Studio", Store],
  ["connections", "Connections", Plug],
  ["agreement", "Agreement", FileSignature],
  ["look", "Appearance", Palette],
  ["blocked", "Do not contact", Ban],
] as const;
type Tab = (typeof TABS)[number][0];

export const Route = createFileRoute("/app/settings")({
  validateSearch: z.object({
    tab: z.enum(["studio", "connections", "agreement", "look", "blocked"]).optional(),
    problem: z.string().max(300).optional(),
  }),
  component: SettingsPage,
});

type Saved = Awaited<ReturnType<typeof getSettings>>;

function SettingsPage() {
  const { tab = "studio", problem } = Route.useSearch();
  const navigate = Route.useNavigate();
  const q = useQuery(load.settings);
  const s = q.data;
  return (
    <>
      <Top icon={<Settings />} title="Settings" />
      <Tabs
        value={tab}
        onValueChange={(next) => next && void navigate({ search: { tab: next as Tab } })}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsList
          aria-label="Settings"
          className="flex h-11 shrink-0 gap-1 scrollbar-none overflow-x-auto overflow-y-hidden border-b border-line px-3"
        >
          {TABS.map(([key, label, Icon]) => (
            <TabsTab
              key={key}
              value={key}
              className="-mb-px flex items-center gap-1.5 border-b-2 border-transparent px-2 text-sm font-medium whitespace-nowrap text-muted hover:text-ink data-[selected]:border-accent data-[selected]:text-ink"
            >
              <Icon className="size-4" />
              {label}
            </TabsTab>
          ))}
        </TabsList>
        {q.isError ? (
          <Failed error={q.error} />
        ) : !s ? (
          <Loading />
        ) : (
          <TabsPanel value={tab} className="min-h-0 flex-1 overflow-y-auto p-4 md:p-8">
            <div className={cx("mx-auto", tab === "agreement" ? "max-w-6xl" : "max-w-2xl")}>
              {problem && (
                <p role="alert" className="mb-5 rounded-lg bg-red-bg px-4 py-3 text-sm text-red-fg">
                  {problem}
                </p>
              )}
              {tab === "studio" && <Studio s={s} />}
              {tab === "connections" && <Connections s={s} />}
              {tab === "agreement" && <Agreement key={s.agreement.version} s={s} />}
              {tab === "look" && <Look />}
              {tab === "blocked" && <Blocked s={s} />}
            </div>
          </TabsPanel>
        )}
      </Tabs>
    </>
  );
}

const Heading = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mb-5">
    <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
    <p className="mt-1 text-sm leading-relaxed text-muted">{children}</p>
  </div>
);

function Studio({ s }: { s: Saved }) {
  const [v, setV] = useState({
    studio: s.profile.studio,
    sender: s.profile.sender,
    address: s.profile.address,
    about: s.profile.about ?? "",
    phone: s.profile.phone ?? "",
    website: s.profile.website ?? "",
    dailyLimit: String(s.profile.dailyLimit),
  });
  const save = useAct(() => saveProfile({ data: { ...v, dailyLimit: Number(v.dailyLimit) } }), { done: "Saved" });
  const text = (key: keyof typeof v) => ({
    value: v[key],
    onChange: (e: { target: { value: string } }) => setV((now) => ({ ...now, [key]: e.target.value })),
  });
  return (
    <>
      <Heading title="Your studio">Clients see these on emails, agreements and their client page.</Heading>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Studio name">
            <Input required {...text("studio")} />
          </Field>
          <Field label="Your name">
            <Input required {...text("sender")} />
          </Field>
        </div>
        <Field label="Postal address" hint="US law requires a postal address on first-contact email. A PO box is fine.">
          <Input placeholder="PO Box 123, Benicia, CA 94510" {...text("address")} />
        </Field>
        <Field
          label="About you"
          hint="One or two sentences in your own words, such as where you live and why you do this. The first email to a business opens with it."
        >
          <Input
            placeholder="I live in Benicia and build websites for businesses around the East Bay."
            {...text("about")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" hint="Optional. Shown under your name on outreach email.">
            <Input type="tel" placeholder="(707) 555-0123" {...text("phone")} />
          </Field>
          <Field label="Your website" hint="Optional. Shown as a plain address, not a link.">
            <Input placeholder="morgannstovold.com" {...text("website")} />
          </Field>
        </div>
        <Field
          label="Outreach emails in 24 hours"
          hint="10 at most. Your client email uses the same mailbox, so a low number protects it."
        >
          <Input type="number" min={0} max={10} className="w-24!" {...text("dailyLimit")} />
        </Field>
        <Button type="submit" look="primary" busy={save.isPending}>
          Save
        </Button>
      </form>
    </>
  );
}

// ── Connections ──────────────────────────────────────────────────────────────────────────────────

type Service = "google" | "stripe" | "claude" | "turnstile" | "pexels" | "pixabay" | "openverse";
/** The ones connected by pasting a key. Openverse hands its key to Studio directly. */
type Keyed = Exclude<Service, "openverse">;
const NAMES: Record<Service, string> = {
  google: "Gmail",
  stripe: "Stripe",
  claude: "Claude",
  turnstile: "Cloudflare check",
  pexels: "Pexels",
  pixabay: "Pixabay",
  openverse: "Openverse",
};

/** Shown only when the mailbox has more than one address of its own to write from. */
function SendFrom() {
  const list = useQuery({ queryKey: ["senders"], queryFn: () => listSenders(), staleTime: 300_000, retry: false });
  const pick = useAct((email: string) => setSender({ data: { email } }), {
    done: "Email now goes out from this address",
  });
  if (!list.data || list.data.all.length < 2) return null;
  return (
    <span className="mt-2 flex max-w-sm items-center gap-2 text-ink">
      <span className="shrink-0">Send from</span>
      <Pick
        plain
        label="Send from"
        value={list.data.from}
        options={list.data.all.map((email) => ({ value: email, label: email }))}
        onPick={(email) => pick.mutate(email)}
      />
    </span>
  );
}

function Connections({ s }: { s: Saved }) {
  const [open, setOpen] = useState<Keyed>();
  const [off, setOff] = useState<Service>();
  const [asking, setAsking] = useState(false);
  const mailbox = useAct(() => disconnectGmail(), { done: "Gmail disconnected" });
  const forget = useAct((service: Service) => disconnectService({ data: { service } }), { done: "Disconnected" });
  const key = (k: { end: string; saved: boolean }) => (
    <>
      Key ending in {k.end}
      {!k.saved && ", from .env"}.{" "}
    </>
  );
  return (
    <>
      <Heading title="Connections">
        Each one is optional. Keys are encrypted before they are stored, and only their last four characters are ever
        shown again.
      </Heading>
      <div className="divide-y divide-line rounded-xl shadow-card">
        <ServiceRow
          name="Gmail"
          mark={<Mail />}
          state={s.google ? (s.google.error ? "Needs attention" : "Connected") : undefined}
          bad={!!s.google?.error}
          actions={
            s.google ? (
              <>
                {s.google.error && (
                  <ButtonLink look="primary" href="/api/google/start">
                    Connect again
                  </ButtonLink>
                )}
                <Button onClick={() => setOff("google")}>Disconnect</Button>
              </>
            ) : s.googleKeys ? (
              <>
                <Button onClick={() => setOpen("google")}>Change setup</Button>
                <ButtonLink look="primary" href="/api/google/start">
                  Sign in with Google
                </ButtonLink>
              </>
            ) : (
              <Button look="primary" onClick={() => setOpen("google")}>
                Connect
              </Button>
            )
          }
        >
          {s.google ? (
            <>
              {s.google.email}.{" "}
              {s.google.error ??
                (s.google.syncedAt ? `Checked ${mid(ago(s.google.syncedAt))}.` : "Waiting for the first check.")}
              {!s.google.error && <SendFrom />}
            </>
          ) : s.googleKeys ? (
            "Setup is done. Sign in with the address clients write to."
          ) : (
            "Send and receive client email. Studio keeps only messages with people in your records."
          )}
        </ServiceRow>
        <ServiceRow
          name="Stripe"
          mark={<CreditCard />}
          state={s.stripe ? (s.stripe.live ? "Live" : "Test mode") : undefined}
          actions={
            <>
              {s.stripe?.saved && <Button onClick={() => setOff("stripe")}>Disconnect</Button>}
              <Button look={s.stripe ? "plain" : "primary"} onClick={() => setOpen("stripe")}>
                {s.stripe ? "Change key" : "Connect"}
              </Button>
            </>
          }
        >
          {s.stripe ? (
            <>
              {key(s.stripe)}
              {s.stripe.live ? "Clients pay for real." : "No real money moves in test mode."}
              {!s.stripe.hook && " Payments are not recorded here yet, because payment updates are not set up."}
            </>
          ) : (
            "Take monthly payments and send invoices for larger work."
          )}
        </ServiceRow>
        <ServiceRow
          name="Claude"
          mark={<Sparkles />}
          state={s.claude ? "Connected" : undefined}
          actions={
            <>
              {s.claude?.saved && <Button onClick={() => setOff("claude")}>Disconnect</Button>}
              <Button look={s.claude ? "plain" : "primary"} onClick={() => setOpen("claude")}>
                {s.claude ? "Change key" : "Connect"}
              </Button>
            </>
          }
        >
          {s.claude ? key(s.claude) : null}
          Designs prototypes, writes drafts, judges websites and finds missing ones.
        </ServiceRow>
        <ServiceRow
          name="Cloudflare check"
          mark={<ShieldCheck />}
          state={s.turnstile ? "Connected" : undefined}
          actions={
            <>
              {s.turnstile && <Button onClick={() => setOff("turnstile")}>Disconnect</Button>}
              <Button look={s.turnstile ? "plain" : "primary"} onClick={() => setOpen("turnstile")}>
                {s.turnstile ? "Change keys" : "Connect"}
              </Button>
            </>
          }
        >
          {s.turnstile ? key(s.turnstile) : null}
          {s.turnstile
            ? "Checks that a person, not a program, sent the form on your front page. Visitors do not see it."
            : "Keeps junk out of Intake by checking that a person sent the form on your front page. Free, and visitors do not see it."}
        </ServiceRow>
        <ServiceRow
          name="Pixabay"
          mark={<Images />}
          state={s.pixabay ? "Connected" : undefined}
          actions={
            <>
              {s.pixabay && <Button onClick={() => setOff("pixabay")}>Disconnect</Button>}
              <Button look={s.pixabay ? "plain" : "primary"} onClick={() => setOpen("pixabay")}>
                {s.pixabay ? "Change key" : "Connect"}
              </Button>
            </>
          }
        >
          {s.pixabay ? key(s.pixabay) : null}
          {s.pixabay || s.pexels
            ? "Free photos for prototypes, where an organization has no good ones of its own."
            : "Free photos for prototypes. Needed for any organization without at least five good photos of its own."}
        </ServiceRow>
        <ServiceRow
          name="Openverse"
          mark={<Images />}
          state={s.openverse ? (s.openverse.state?.verified === false ? "Check your email" : "Connected") : undefined}
          bad={s.openverse?.state?.verified === false}
          actions={
            s.openverse ? (
              <Button onClick={() => setOff("openverse")}>Disconnect</Button>
            ) : (
              <Button onClick={() => setAsking(true)}>Get a free key</Button>
            )
          }
        >
          {s.openverse
            ? s.openverse.state?.verified === false
              ? "Openverse has the key but is waiting for you to click the link it emailed. Until then it allows only a few searches a day."
              : s.openverse.state
                ? "Confirmed and working. Used alongside your other library, so each photo has more to choose from."
                : "The key is saved, but Openverse did not answer just now."
            : "A second library of free photos, used alongside Pixabay so each photo has more to choose from. Only photos given to the public domain are used."}
        </ServiceRow>
        {s.pexels && (
          <ServiceRow
            name="Pexels"
            mark={<Images />}
            state={s.pexels ? "Connected" : undefined}
            actions={
              <>
                {s.pexels && <Button onClick={() => setOff("pexels")}>Disconnect</Button>}
                <Button look={s.pexels ? "plain" : "primary"} onClick={() => setOpen("pexels")}>
                  {s.pexels ? "Change key" : "Connect"}
                </Button>
              </>
            }
          >
            {s.pexels ? key(s.pexels) : null}
            Larger photos than Pixabay, used first while this key works. Pexels has stopped giving out new keys.
          </ServiceRow>
        )}
      </div>
      <Leaving>{open && <Connect service={open} appUrl={s.appUrl} onClose={() => setOpen(undefined)} />}</Leaving>
      <Leaving>{asking && <Openverse email={s.google?.email ?? ""} onClose={() => setAsking(false)} />}</Leaving>
      <Confirm
        open={!!off}
        onClose={() => setOff(undefined)}
        title={`Disconnect ${off ? NAMES[off] : ""}?`}
        text={
          off === "google"
            ? "Studio stops reading and sending email. Emails already here stay. You can connect again at any time."
            : off === "stripe"
              ? "Studio forgets the key. Plans already running in Stripe keep charging, but changes to them stop appearing here."
              : "Studio forgets the key. Drafts and prototypes already made stay."
        }
        action="Disconnect"
        onConfirm={() => off && (off === "google" ? mailbox.mutate(undefined) : forget.mutate(off))}
      />
    </>
  );
}

function Openverse({ email: first, onClose }: { email: string; onClose: () => void }) {
  const [email, setEmail] = useState(first);
  const ask = useAct(() => connectOpenverse({ data: { email } }), {
    done: "Key saved. Now click the link Openverse emails you.",
    after: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Get a free Openverse key"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look="primary"
            busy={ask.isPending}
            disabled={!email.includes("@")}
            onClick={() => ask.mutate(undefined)}
          >
            Get the key
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-ink-2">
          Openverse is a free library run by WordPress. Studio asks it for a key and saves it here. Openverse then
          emails you a link, and the key works fully once you click it.
        </p>
        <Field label="Your email address" hint="This is sent to Openverse, and nothing else about you is.">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

const ServiceRow = ({
  name,
  mark,
  state,
  bad,
  actions,
  children,
}: {
  name: string;
  mark: ReactNode;
  state: string | undefined;
  bad?: boolean;
  actions: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex items-start gap-3.5 p-4 max-sm:flex-wrap">
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent [&_svg]:size-4.5"
    >
      {mark}
    </span>
    <div className="min-w-0 flex-1">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {name}
        {state && <Tag tone={bad ? "red" : state === "Test mode" ? "amber" : "green"}>{state}</Tag>}
      </h3>
      <div className="mt-0.5 text-sm leading-relaxed text-muted">{children}</div>
    </div>
    <div className="flex shrink-0 gap-2">{actions}</div>
  </div>
);

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <li className="flex gap-3 text-sm leading-relaxed">
    <span className="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-hover text-xs font-semibold">
      {n}
    </span>
    <div className="min-w-0 flex-1">{children}</div>
  </li>
);
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
  >
    {children}
    <ExternalLink className="size-3" />
  </a>
);
const Address = ({ value }: { value: string }) => (
  <span className="mt-1.5 flex items-center gap-1 rounded-lg bg-sunken py-1 pr-1 pl-3">
    <code className="min-w-0 flex-1 truncate font-mono text-xs">{value}</code>
    <Button look="ghost" aria-label="Copy address" icon={<Copy />} onClick={() => copy(value, "Address copied")} />
  </span>
);

function Connect({ service, appUrl, onClose }: { service: Keyed; appUrl: string; onClose: () => void }) {
  const [v, setV] = useState({ key: "", hook: "", id: "", secret: "" });
  const text = (name: keyof typeof v) => ({
    value: v[name],
    onChange: (e: { target: { value: string } }) => setV((now) => ({ ...now, [name]: e.target.value })),
    autoComplete: "off",
    spellCheck: false,
  });
  const save = useAct(
    () =>
      connectService({
        data:
          service === "google" || service === "turnstile"
            ? { service, id: v.id, secret: v.secret }
            : service === "stripe"
              ? { service, key: v.key, hook: v.hook }
              : { service, key: v.key },
      }),
    {
      after: ({ note }) => {
        if (service === "google") return location.assign("/api/google/start");
        onClose();
        toast(note ? `Stripe is connected. ${note}` : `${NAMES[service]} is connected`);
      },
    },
  );
  const ready =
    service === "google" || service === "turnstile"
      ? v.id.trim() && v.secret.trim()
      : v.key.trim() || (service === "stripe" && v.hook.trim());
  return (
    <Modal open onClose={onClose} title={`Connect ${NAMES[service]}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <ol className="space-y-4">
          {service === "google" && (
            <>
              <Step n={1}>
                Open <Out href="https://console.cloud.google.com/apis/library/gmail.googleapis.com">the Gmail API</Out>{" "}
                with your studio&apos;s Google account and turn it on.
              </Step>
              <Step n={2}>
                Make an OAuth client on{" "}
                <Out href="https://console.cloud.google.com/auth/clients">Google&apos;s clients page</Out>. Choose “Web
                application”, set the audience to Internal, and add this redirect address:
                <Address value={`${appUrl}/api/google/callback`} />
              </Step>
              <Step n={3}>
                Paste the two values Google shows. You only do this once.
                <div className="mt-3 space-y-4">
                  <Field label="Client ID">
                    <Input {...text("id")} placeholder="….apps.googleusercontent.com" />
                  </Field>
                  <Field label="Client secret">
                    <Input type="password" {...text("secret")} />
                  </Field>
                </div>
              </Step>
            </>
          )}
          {service === "stripe" && (
            <>
              <Step n={1}>
                Open <Out href="https://dashboard.stripe.com/test/apikeys">API keys in Stripe</Out>. Start in test mode:
                nothing is charged until you switch to a live key.
              </Step>
              <Step n={2}>
                Make a restricted key with write access to Customers, Checkout Sessions, Invoices, Subscriptions,
                Products, Prices and Webhook Endpoints, then paste it here.
                <div className="mt-3">
                  <Field label="Key">
                    <Input type="password" {...text("key")} placeholder="rk_test_…" />
                  </Field>
                </div>
              </Step>
              <li>
                <details className="text-sm">
                  <summary className="w-fit rounded text-muted hover:text-ink">I have a webhook signing secret</summary>
                  <div className="mt-3">
                    <Field
                      label="Signing secret"
                      hint={`Leave it empty and Studio sets this up once it has its own web address. By hand, use ${appUrl}/api/stripe/webhook. To add a secret to the key already saved, leave the key empty.`}
                    >
                      <Input type="password" {...text("hook")} placeholder="whsec_…" />
                    </Field>
                  </div>
                </details>
              </li>
            </>
          )}
          {(service === "pexels" || service === "pixabay") && (
            <>
              <Step n={1}>
                {service === "pixabay" ? (
                  <>
                    Make a free account at Pixabay and sign in. Then open{" "}
                    <Out href="https://pixabay.com/api/docs/">the Pixabay API page</Out>. Your key is shown in green
                    under "Search Images", next to "key".
                  </>
                ) : (
                  <>
                    Copy your key from <Out href="https://www.pexels.com/api/">the Pexels API page</Out>.
                  </>
                )}
              </Step>
              <Step n={2}>
                Paste it here.
                <div className="mt-3">
                  <Field label="Key">
                    <Input type="password" {...text("key")} />
                  </Field>
                </div>
              </Step>
            </>
          )}
          {service === "turnstile" && (
            <>
              <Step n={1}>
                Open <Out href="https://dash.cloudflare.com/?to=/:account/turnstile">Turnstile in Cloudflare</Out> and
                add a widget. Enter this site&apos;s address as the hostname:
                <Address value={new URL(appUrl).hostname} />
              </Step>
              <Step n={2}>For the widget mode choose “Invisible”, so visitors never see a box to tick.</Step>
              <Step n={3}>
                Paste the two keys Cloudflare shows.
                <div className="mt-3 space-y-4">
                  <Field label="Site key">
                    <Input {...text("id")} placeholder="0x…" />
                  </Field>
                  <Field label="Secret key">
                    <Input type="password" {...text("secret")} />
                  </Field>
                </div>
              </Step>
            </>
          )}
          {service === "claude" && (
            <>
              <Step n={1}>
                Open <Out href="https://platform.claude.com/settings/keys">API keys in the Claude Console</Out> and make
                a key for Studio. It is billed separately from a Claude subscription.
              </Step>
              <Step n={2}>
                Paste it here.
                <div className="mt-3">
                  <Field label="Key">
                    <Input type="password" {...text("key")} placeholder="sk-ant-…" />
                  </Field>
                </div>
              </Step>
            </>
          )}
        </ol>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="primary" busy={save.isPending} disabled={!ready}>
            {service === "google" ? "Save and sign in" : save.isPending ? "Checking" : "Check and connect"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ── Agreement ────────────────────────────────────────────────────────────────────────────────────

function Agreement({ s }: { s: Saved }) {
  const [body, setBody] = useState(s.agreement.body);
  const changed = body.trim() !== s.agreement.body.trim();
  const save = useAct(() => saveTemplate({ data: { body } }), { done: "Agreement saved" });
  const values = valuesFor(
    {
      studio: s.profile.studio,
      studioAddress: s.profile.address,
      studioEmail: s.google?.email ?? "",
      client: "Example Charity",
      clientAddress: "100 First St, Benicia, CA 94510",
      clientContact: "Alex Example",
      version: s.agreement.version,
    },
    "managed",
  );
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <Heading title="Service agreement">
          The standard wording for every client, shown with an example. Change it for one client from their Billing tab.
        </Heading>
        <div className="mb-5 flex gap-2">
          {body.trim() !== STARTER.body.trim() && (
            <Button look="ghost" onClick={() => setBody(STARTER.body)}>
              Use original wording
            </Button>
          )}
          {changed && <Button onClick={() => setBody(s.agreement.body)}>Undo changes</Button>}
          <Button look="primary" busy={save.isPending} disabled={!changed} onClick={() => save.mutate(undefined)}>
            Save wording
          </Button>
        </div>
      </div>
      <p className="mb-5 text-sm text-muted">
        Current version: {s.agreement.version}
        {s.agreement.savedAt && `, saved ${mid(day(s.agreement.savedAt))}`}. Agreements already sent or signed keep the
        wording they went out with.
      </p>
      <AgreementEditor body={body} values={values} onChange={setBody} />
    </>
  );
}

// ── Appearance and blocked addresses ─────────────────────────────────────────────────────────────

const LOOKS = [
  ["light", "Light", ["#ffffff", "#f7f8f7", "#d9dfdc", "#12614f"]],
  ["dark", "Dark", ["#141615", "#0e100f", "#363c3a", "#3db893"]],
] as const;

function Look() {
  const { value } = usePreference(theme);
  const sketch = ([surface, side, line, accent]: readonly string[], half?: boolean) => (
    <svg viewBox="0 0 160 96" aria-hidden className={cx("block w-full", half && "absolute inset-0")}>
      <g clipPath={half ? "inset(0 0 0 50%)" : undefined}>
        <rect width="160" height="96" fill={surface} />
        <rect width="46" height="96" fill={side} />
        <rect x="10" y="12" width="24" height="5" rx="2.5" fill={accent} />
        {[28, 40, 52].map((y) => (
          <rect key={y} x="10" y={y} width="26" height="4" rx="2" fill={line} />
        ))}
        <rect x="126" y="9" width="24" height="10" rx="3" fill={accent} />
        {[34, 50, 66].map((y) => (
          <rect key={y} x="58" y={y} width="92" height="4" rx="2" fill={line} />
        ))}
      </g>
    </svg>
  );
  const card = (key: "light" | "dark" | "system", label: string, picture: ReactNode) => (
    <button
      key={key}
      type="button"
      aria-pressed={value === key}
      onClick={() => theme.set(key)}
      className="text-left text-sm font-medium"
    >
      <span
        className={cx(
          "relative block overflow-hidden rounded-xl",
          value === key ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : "shadow-card",
        )}
      >
        {picture}
      </span>
      <span className="mt-2.5 flex items-center gap-1.5">
        {label}
        {value === key && <Check className="size-4 text-accent" />}
      </span>
    </button>
  );
  return (
    <>
      <Heading title="Appearance">
        Saved in this browser. You can also switch from the menu under your studio name.
      </Heading>
      <div className="grid gap-5 sm:grid-cols-3">
        {LOOKS.map(([key, label, colors]) => card(key, label, sketch(colors)))}
        {card(
          "system",
          "Same as this device",
          <>
            {sketch(LOOKS[0][2])}
            {sketch(LOOKS[1][2], true)}
          </>,
        )}
      </div>
    </>
  );
}

function Blocked({ s }: { s: Saved }) {
  const [block, setBlock] = useState("");
  const add = useAct(() => blockEmail({ data: { email: block.trim() } }), {
    done: "Blocked",
    after: () => setBlock(""),
  });
  return (
    <>
      <Heading title="Do not contact">
        Outreach never goes to these addresses. Anyone who says no, and any address that bounces, is added by itself.
      </Heading>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(undefined);
        }}
      >
        <Input
          type="email"
          required
          aria-label="Email address to block"
          placeholder="name@example.org"
          value={block}
          onChange={(e) => setBlock(e.target.value)}
        />
        <Button type="submit" busy={add.isPending} className="h-8.5">
          Block
        </Button>
      </form>
      <ul className="mt-4 divide-y divide-line text-sm">
        {s.blocked.map((b) => (
          <li key={b.email} className="flex justify-between gap-3 py-2.5">
            <span className="truncate">{b.email}</span>
            <span className="shrink-0 text-muted">
              {b.reason}, {mid(day(b.createdAt))}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
