import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { isBuilding } from "~/lib/activity.ts";
import { useBuild } from "~/lib/builds.ts";
import { ago, mid } from "~/lib/format.ts";
import { KIT } from "~/lib/kit.ts";
import { JUDGING_LASTS, withPictures } from "~/lib/prototype.ts";
import { type listPrototypes, startPrototype } from "~/server/fns.ts";

import { Button, type ButtonLook, ButtonLink, cx, Tag, useAct } from "./ui.tsx";

export type Prototype = Awaited<ReturnType<typeof listPrototypes>>[number];

/** Where a prototype stands, in one colored word. What needs you comes before what is merely true. */
export function PrototypeState({ p }: { p: Prototype }) {
  const building = useBuild(p.id);
  // The database knows about builds started before a reload or in another window.
  if ((building && !building.problem) || isBuilding(p.buildingAt)) return <Tag tone="violet">Building</Tag>;
  if (p.held) return <Tag tone="amber">Needs you: choose photos</Tag>;
  if (p.problem) return <Tag tone="red">Problem</Tag>;
  if (!p.newest) return <Tag>Not started</Tag>;
  if (p.judgingSince && Date.now() - p.judgingSince < JUDGING_LASTS) return <Tag tone="violet">Being judged</Tag>;
  if (p.unfinished) return <Tag tone="amber">Unfinished</Tag>;
  if (!p.sharedVersion) return <Tag tone="amber">Draft</Tag>;
  if (p.expiresAt < Date.now()) return <Tag>Link expired</Tag>;
  if (p.sharedVersion < p.newest) return <Tag tone="green">Shared, version {p.sharedVersion}</Tag>;
  return <Tag tone="green">Shared</Tag>;
}

/** What the judges made of the newest version. */
export function PrototypeJudged({ p }: { p: Prototype }) {
  if (!p.newest || p.passed === null || !p.scores) return <span className="text-muted">Not judged</span>;
  return (
    <span className="flex items-center gap-2">
      <Tag tone={p.passed ? "green" : "red"}>{p.passed ? "Passed" : "Did not pass"}</Tag>
      <span className="text-muted tabular-nums">{p.scores}</span>
    </span>
  );
}

/** Opens the studio for a lead or a company. */
export function MakePrototype({
  from,
  look = "plain",
  disabled,
  children,
}: {
  from: { leadId: string } | { companyId: string };
  look?: ButtonLook;
  disabled?: boolean;
  children: string;
}) {
  const navigate = useNavigate();
  const start = useAct(() => startPrototype({ data: from }), {
    after: ({ id }) => void navigate({ to: "/app/prototypes/$id", params: { id } }),
  });
  return (
    <Button
      look={look}
      icon={<Sparkles />}
      disabled={disabled ?? false}
      busy={start.isPending}
      onClick={() => start.mutate(undefined)}
    >
      {children}
    </Button>
  );
}

/** A company's prototypes, on its Website tab. */
export function PrototypeRow({ p }: { p: Prototype }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-4 py-3 shadow-card">
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-medium">{p.summary || (p.newest ? `Version ${p.newest}` : "No design yet")}</p>
        <p className="mt-0.5 text-muted">
          {p.newest ? `Version ${p.newest}, changed ${mid(ago(p.updatedAt))}` : `Added ${mid(ago(p.createdAt))}`}
        </p>
      </div>
      <PrototypeState p={p} />
      {p.newest && (
        <ButtonLink newTab look="ghost" href={`/c/${p.token}`} icon={<ExternalLink />}>
          View
        </ButtonLink>
      )}
      <ButtonLink to={`/app/prototypes/${p.id}`}>Open</ButtonLink>
    </div>
  );
}

const WIDTH = { desktop: 1280, phone: 390 };
export type Device = keyof typeof WIDTH;

/** A page at its real width, shrunk to fit the space there is. */
function useFit(device: Device) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setSize({ width, height });
    });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  // A wide window shows the page as wide as it is, instead of leaving gray on both sides.
  const width = device === "desktop" ? Math.max(WIDTH.desktop, size.width) : WIDTH[device];
  const scale = Math.min(1, size.width / width);
  return {
    box,
    frame: {
      width: width * scale,
      height: size.height,
      hidden: size.width === 0,
      inner: { width, height: scale ? size.height / scale : 0, transform: `scale(${scale})`, transformOrigin: "0 0" },
    },
  };
}

// The page being drawn is not cleaned yet, so it may not run anything or load from anywhere but Google Fonts.
const RULES = `<meta http-equiv="content-security-policy" content="default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; form-action 'none'; base-uri 'none'">`;

/** Shows the page while Claude writes it, piece by piece. */
function Drawing({ html, base }: { html: string; base: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const written = useRef(-1);
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    if (written.current < 0 || html.length < written.current) {
      doc.open();
      doc.write(`<!doctype html><html><head>${RULES}${KIT}`);
      written.current = 0;
    }
    // Only whole pieces: a tag or rule cut in half could be read as something else.
    const end = Math.max(html.lastIndexOf(">"), html.lastIndexOf("}")) + 1;
    if (end <= written.current) return;
    doc.write(withPictures(html.slice(written.current, end), base));
    written.current = end;
    // Follow the page down as it grows, as you would when reading along.
    doc.defaultView?.scrollTo({ top: doc.documentElement.scrollHeight });
  }, [html, base]);
  return <iframe ref={frame} title="The page so far" sandbox="allow-same-origin" className="size-full bg-white" />;
}

export function Preview({
  device,
  src,
  drawing,
  base,
}: {
  device: Device;
  src: string | undefined;
  /** The unfinished page, while there is one. */
  drawing: string;
  base: string;
}) {
  const { box, frame } = useFit(device);
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-hidden">
      <div
        className={cx("mx-auto overflow-hidden rounded-lg bg-white shadow-card", frame.hidden && "invisible")}
        style={{ width: frame.width, height: frame.height }}
      >
        <div style={frame.inner}>
          {drawing ? (
            <Drawing html={drawing} base={base} />
          ) : (
            src && <iframe key={src} src={src} title="Prototype" className="size-full bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}
