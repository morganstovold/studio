/**
 * The sections a post can hold besides plain writing: a photo beside text, a row of photos, before and after, a
 * quote, a box that stands out, key facts, a button and a video. Each is a fixed shape a person fills in. There is
 * nothing to lay out and no look to choose: the client's own site styles every one of them (see lib/doc.ts for what
 * each becomes on the page).
 */
import { type Editor, mergeAttributes, Node } from "@tiptap/core";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import type { ReactNodeViewProps } from "@tiptap/react";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Columns2,
  GalleryHorizontal,
  Image as ImageIcon,
  ListChecks,
  MessageSquareQuote,
  Minus,
  MousePointerClick,
  Plus,
  SplitSquareHorizontal,
  StickyNote,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { type ComponentType, createContext, type ReactNode, useContext } from "react";

import type { Doc, DocNode, Picture } from "~/db/schema.ts";
import { type Fact, isPicture, picturesOf, safeHref, videoOf } from "~/lib/doc.ts";

import { AddPhotos, Pic, PhotoWords } from "./content.tsx";
import { cx, Input, Modal, Segmented, Textarea } from "./ui.tsx";

/** The client page's key, which a section needs to add a photo. The editor provides it. */
export const TokenContext = createContext("");

// ── Moving a section ─────────────────────────────────────────────────────────────────────────────────────────────

/** Swaps the block at `pos` with the one above or below it. */
function move(editor: Editor, pos: number | undefined, by: -1 | 1) {
  if (pos === undefined) return;
  const { state, view } = editor;
  const $pos = state.doc.resolve(pos);
  const index = $pos.index();
  const parent = $pos.parent;
  const other = index + by;
  if (other < 0 || other >= parent.childCount) return;
  const node = parent.child(index);
  const tr = state.tr.delete(pos, pos + node.nodeSize);
  tr.insert(by === -1 ? pos - parent.child(other).nodeSize : pos + parent.child(other).nodeSize, node);
  view.dispatch(tr.scrollIntoView());
}

function Bar({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

/** The frame every section sits in: what it is, anything it can be switched between, and move and remove. */
function Shell({
  name,
  props,
  controls,
  children,
}: {
  name: string;
  props: ReactNodeViewProps;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const { editor, getPos, deleteNode, selected } = props;
  return (
    <NodeViewWrapper className={cx("my-5 rounded-xl bg-raised ring-1", selected ? "ring-accent" : "ring-line")}>
      <div
        contentEditable={false}
        data-drag-handle
        className="flex min-h-9 cursor-grab flex-wrap items-center gap-1 border-b border-line px-2 py-1 select-none"
      >
        <span className="mr-auto px-1 text-xs font-medium tracking-wide text-muted uppercase">{name}</span>
        {controls}
        <Bar label="Move up" onClick={() => move(editor, getPos(), -1)}>
          <ArrowUp />
        </Bar>
        <Bar label="Move down" onClick={() => move(editor, getPos(), 1)}>
          <ArrowDown />
        </Bar>
        <Bar label={`Remove this ${name.toLowerCase()}`} onClick={() => deleteNode()}>
          <Trash2 />
        </Bar>
      </div>
      <div className="p-3">{children}</div>
    </NodeViewWrapper>
  );
}

/** The section's values as they are now, not as they were when this was last drawn: uploads finish out of order. */
const now = (props: ReactNodeViewProps) => {
  const pos = props.getPos();
  return (pos === undefined ? null : props.editor.state.doc.nodeAt(pos)?.attrs) ?? props.node.attrs;
};

// ── The sections ─────────────────────────────────────────────────────────────────────────────────────────────────

const WIDTHS = [
  { value: "normal", label: "Normal" },
  { value: "wide", label: "Wide" },
  { value: "full", label: "Full width" },
] as const;

function PictureView(props: ReactNodeViewProps) {
  const picture = props.node.attrs as unknown as Picture & { size?: string };
  if (!isPicture(picture)) return <NodeViewWrapper />;
  const size = picture.size === "wide" || picture.size === "full" ? picture.size : "normal";
  return (
    <Shell
      name="Photo"
      props={props}
      controls={
        <Segmented
          label="How wide"
          value={size}
          options={WIDTHS}
          onPick={(next) => props.updateAttributes({ size: next })}
        />
      }
    >
      <div className="grid place-items-center rounded-lg bg-sunken">
        {/* A tall photo is held to a comfortable height here, so the words around it stay in view. */}
        <Pic picture={picture} sizes="44rem" className="h-auto max-h-[26rem] w-auto max-w-full rounded-lg" />
      </div>
      <div className="mt-2" contentEditable={false}>
        <PhotoWords
          picture={picture}
          onChange={(next) => props.updateAttributes({ alt: next.alt, caption: next.caption ?? null })}
        />
      </div>
    </Shell>
  );
}

function SplitView(props: ReactNodeViewProps) {
  const token = useContext(TokenContext);
  const picture = isPicture(props.node.attrs.picture) ? props.node.attrs.picture : null;
  const flip = props.node.attrs.flip === true;
  return (
    <Shell
      name="Photo beside text"
      props={props}
      controls={
        <Bar
          label={flip ? "Put the photo on the left" : "Put the photo on the right"}
          onClick={() => props.updateAttributes({ flip: !flip })}
        >
          <ArrowLeftRight />
        </Bar>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div contentEditable={false} className={cx("min-w-0", flip && "sm:order-2")}>
          {picture ? (
            <div className="space-y-2">
              <div className="relative">
                <Pic picture={picture} sizes="22rem" className="max-h-72 w-full rounded-lg object-cover" />
                <button
                  type="button"
                  aria-label="Choose a different photo"
                  title="Choose a different photo"
                  onClick={() => props.updateAttributes({ picture: null })}
                  className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <X className="size-4" />
                </button>
              </div>
              <PhotoWords picture={picture} onChange={(next) => props.updateAttributes({ picture: next })} />
            </div>
          ) : (
            <AddPhotos
              token={token}
              label="Add the photo"
              className="h-full min-h-40"
              onAdd={(added) => props.updateAttributes({ picture: added })}
            />
          )}
        </div>
        <NodeViewContent className="section-text min-w-0" />
      </div>
    </Shell>
  );
}

function PhotosView(props: ReactNodeViewProps) {
  const token = useContext(TokenContext);
  const compare = props.node.attrs.compare === true;
  const pictures = picturesOf(props.node.attrs.pictures);
  const most = compare ? 2 : 12;
  const set = (next: Picture[]) => props.updateAttributes({ pictures: next.slice(0, most) });
  const add = (added: Picture) => set([...picturesOf(now(props).pictures), added]);
  return (
    <Shell name={compare ? "Before and after" : "Photo row"} props={props}>
      <div contentEditable={false}>
        <div
          className={cx("grid gap-3", compare || pictures.length < 3 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}
        >
          {pictures.map((picture, at) => (
            <figure key={picture.id} className="min-w-0 space-y-1.5">
              <div className="relative">
                <Pic picture={picture} sizes="16rem" className="aspect-[4/3] w-full rounded-lg object-cover" />
                {compare && (
                  <span className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-xs font-medium text-white">
                    {at === 0 ? "Before" : "After"}
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Remove this photo"
                  title="Remove this photo"
                  onClick={() => set(pictures.filter((p) => p.id !== picture.id))}
                  className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <X className="size-4" />
                </button>
              </div>
              <Input
                aria-label="Caption"
                placeholder="Caption (optional)"
                value={picture.caption ?? ""}
                maxLength={200}
                onChange={(event) =>
                  set(pictures.map((p) => (p.id === picture.id ? { ...p, caption: event.target.value } : p)))
                }
              />
            </figure>
          ))}
          {pictures.length < most && (
            <AddPhotos
              token={token}
              many={!compare}
              label={
                compare
                  ? pictures.length === 0
                    ? "Add the before photo"
                    : "Add the after photo"
                  : pictures.length === 0
                    ? "Add two to four photos"
                    : "Add more"
              }
              className="min-h-32"
              onAdd={add}
            />
          )}
        </div>
        {compare && pictures.length === 2 && (
          <button
            type="button"
            onClick={() => set([pictures[1]!, pictures[0]!])}
            className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
          >
            <ArrowLeftRight className="size-4" /> Swap before and after
          </button>
        )}
      </div>
    </Shell>
  );
}

function QuoteView(props: ReactNodeViewProps) {
  return (
    <Shell name="Quote" props={props}>
      <div contentEditable={false} className="space-y-2">
        <Textarea
          rows={3}
          aria-label="What they said"
          placeholder="What they said"
          value={(props.node.attrs.text as string) ?? ""}
          maxLength={600}
          onChange={(event) => props.updateAttributes({ text: event.target.value })}
          className="font-serif text-lg!"
        />
        <Input
          aria-label="Who said it"
          placeholder="Who said it, such as Dana M., Benicia homeowner (optional)"
          value={(props.node.attrs.name as string) ?? ""}
          maxLength={120}
          onChange={(event) => props.updateAttributes({ name: event.target.value })}
        />
      </div>
    </Shell>
  );
}

function NoteView(props: ReactNodeViewProps) {
  return (
    <Shell name="Highlight box" props={props}>
      <NodeViewContent className="section-text rounded-lg bg-accent/5 px-4 py-3" />
    </Shell>
  );
}

function FactsView(props: ReactNodeViewProps) {
  const items = (Array.isArray(props.node.attrs.items) ? props.node.attrs.items : []) as Fact[];
  const set = (next: Fact[]) => props.updateAttributes({ items: next });
  return (
    <Shell name="Key facts" props={props}>
      <div contentEditable={false} className="space-y-2">
        {items.map((item, at) => (
          // The rows have no name of their own, and their words change as they are typed.
          // oxlint-disable-next-line react/no-array-index-key
          <div key={at} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2">
            <Input
              aria-label="What it is"
              placeholder="Location"
              value={item.label ?? ""}
              maxLength={40}
              onChange={(event) => set(items.map((one, i) => (i === at ? { ...one, label: event.target.value } : one)))}
            />
            <Input
              aria-label="Its value"
              placeholder="Benicia, CA"
              value={item.value ?? ""}
              maxLength={80}
              onChange={(event) => set(items.map((one, i) => (i === at ? { ...one, value: event.target.value } : one)))}
            />
            <Bar label="Remove this fact" onClick={() => set(items.filter((_, i) => i !== at))}>
              <X />
            </Bar>
          </div>
        ))}
        {items.length < 8 && (
          <button
            type="button"
            onClick={() => set([...items, { label: "", value: "" }])}
            className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
          >
            <Plus className="size-4" /> Add a fact
          </button>
        )}
      </div>
    </Shell>
  );
}

function ActionView(props: ReactNodeViewProps) {
  const link = (props.node.attrs.href as string) ?? "";
  const bad = link.trim() !== "" && !safeHref(link);
  return (
    <Shell name="Button" props={props}>
      <div contentEditable={false} className="grid gap-2 sm:grid-cols-2">
        <Input
          aria-label="What the button says"
          placeholder="What the button says, such as Get a quote"
          value={(props.node.attrs.label as string) ?? ""}
          maxLength={40}
          onChange={(event) => props.updateAttributes({ label: event.target.value })}
        />
        <Input
          aria-label="Where it goes"
          placeholder="Where it goes: /contact/ or https://…"
          value={link}
          maxLength={500}
          onChange={(event) => props.updateAttributes({ href: event.target.value })}
          onBlur={() => {
            // "example.com" is what people type. It is a web address all the same.
            const typed = link.trim();
            if (typed && !safeHref(typed) && /^[\w-]+(\.[\w-]+)+/.test(typed))
              props.updateAttributes({ href: `https://${typed}` });
          }}
        />
        {bad && (
          <p className="text-sm text-red-fg sm:col-span-2">
            That is not an address a button can go to. Use a page of your site such as /contact/, or a full web address.
          </p>
        )}
      </div>
    </Shell>
  );
}

function VideoView(props: ReactNodeViewProps) {
  const url = (props.node.attrs.url as string) ?? "";
  const video = videoOf(url);
  return (
    <Shell name="Video" props={props}>
      <div contentEditable={false} className="space-y-2">
        <Input
          aria-label="The video's address"
          placeholder="Paste a YouTube or Vimeo link"
          value={url}
          maxLength={300}
          onChange={(event) => props.updateAttributes({ url: event.target.value })}
        />
        {video ? (
          <div className="aspect-video overflow-hidden rounded-lg bg-sunken">
            <iframe
              src={video.src}
              title={video.title}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              className="size-full border-0"
            />
          </div>
        ) : (
          url.trim() !== "" && (
            <p className="text-sm text-red-fg">
              That does not look like a YouTube or Vimeo link. Copy the address from the video's own page.
            </p>
          )
        )}
      </div>
    </Shell>
  );
}

// ── As parts of the document ─────────────────────────────────────────────────────────────────────────────────────

/**
 * One kind of section. Its values travel as one piece of JSON when it is copied or cut, so a pasted section comes
 * back whole.
 */
function section(
  name: string,
  view: ComponentType<ReactNodeViewProps>,
  defaults: Record<string, unknown>,
  content?: string,
) {
  return Node.create({
    name,
    group: "block",
    ...(content ? { content, isolating: true, defining: true } : { atom: true }),
    draggable: true,
    selectable: true,
    addAttributes() {
      return Object.fromEntries(
        Object.entries(defaults).map(([key, value]) => [key, { default: value, rendered: false }]),
      );
    },
    parseHTML: () => [
      {
        tag: `div[data-section="${name}"]`,
        getAttrs: (element) => {
          try {
            return JSON.parse((element as HTMLElement).dataset.values ?? "{}") as Record<string, unknown>;
          } catch {
            return {};
          }
        },
      },
    ],
    renderHTML: ({ node, HTMLAttributes }) => {
      const attrs = mergeAttributes(HTMLAttributes, {
        "data-section": name,
        "data-values": JSON.stringify(node.attrs),
      });
      return content ? ["div", attrs, 0] : ["div", attrs];
    },
    addNodeView: () => ReactNodeViewRenderer(view),
  });
}

const WRITING = "(paragraph | heading | bulletList | orderedList)+";

export const SECTIONS = [
  section("picture", PictureView, { id: "", width: 0, height: 0, alt: "", caption: null, widths: [], size: "normal" }),
  section("split", SplitView, { picture: null, flip: false }, WRITING),
  section("photos", PhotosView, { pictures: [], compare: false }),
  section("pullQuote", QuoteView, { text: "", name: "" }),
  section("note", NoteView, {}, "(paragraph | bulletList | orderedList)+"),
  section("facts", FactsView, { items: [] }),
  section("action", ActionView, { label: "", href: "" }),
  section("video", VideoView, { url: "" }),
];

// ── Adding one ───────────────────────────────────────────────────────────────────────────────────────────────────

const para = (): DocNode => ({ type: "paragraph" });
const heading = (text: string): DocNode => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});
const facts = (...labels: string[]): DocNode => ({
  type: "facts",
  attrs: { items: labels.map((label) => ({ label, value: "" })) },
});

interface Choice {
  key: string;
  name: string;
  about: string;
  icon: ReactNode;
  /** Needs a photo, so it is not offered where photos are added another way (an album's story). */
  photo?: boolean;
  make: () => DocNode;
}

const CHOICES: Choice[] = [
  {
    key: "split",
    name: "Photo beside text",
    about: "A photo on one half, your words on the other.",
    icon: <Columns2 />,
    photo: true,
    make: () => ({ type: "split", attrs: { picture: null, flip: false }, content: [para()] }),
  },
  {
    key: "photos",
    name: "Photo row",
    about: "Two to four photos side by side, or a small grid.",
    icon: <GalleryHorizontal />,
    photo: true,
    make: () => ({ type: "photos", attrs: { pictures: [], compare: false } }),
  },
  {
    key: "compare",
    name: "Before and after",
    about: "Two photos, labelled, next to each other.",
    icon: <SplitSquareHorizontal />,
    photo: true,
    make: () => ({ type: "photos", attrs: { pictures: [], compare: true } }),
  },
  {
    key: "quote",
    name: "Quote",
    about: "Something a customer said, with their name.",
    icon: <MessageSquareQuote />,
    make: () => ({ type: "pullQuote", attrs: { text: "", name: "" } }),
  },
  {
    key: "note",
    name: "Highlight box",
    about: "A short note that stands out from the rest.",
    icon: <StickyNote />,
    make: () => ({ type: "note", content: [para()] }),
  },
  {
    key: "facts",
    name: "Key facts",
    about: "A few details at a glance: location, year, type of work.",
    icon: <ListChecks />,
    make: () => facts("Location", "Year", "Type of work"),
  },
  {
    key: "action",
    name: "Button",
    about: "A button that takes the reader somewhere.",
    icon: <MousePointerClick />,
    make: () => ({ type: "action", attrs: { label: "", href: "" } }),
  },
  {
    key: "video",
    name: "Video",
    about: "A YouTube or Vimeo video, from its link.",
    icon: <Video />,
    make: () => ({ type: "video", attrs: { url: "" } }),
  },
  {
    key: "line",
    name: "Dividing line",
    about: "A line between two parts.",
    icon: <Minus />,
    make: () => ({ type: "horizontalRule" }),
  },
];

/** Puts a section after the block the cursor is in, or in its place when that block is an empty line. */
export function insertSection(editor: Editor, node: DocNode) {
  const { $from } = editor.state.selection;
  if ($from.depth === 0) {
    editor.chain().focus().insertContent([node, para()]).run();
    return;
  }
  const block = $from.node(1);
  const empty = block.type.name === "paragraph" && block.content.size === 0;
  const range = empty ? { from: $from.before(1), to: $from.after(1) } : $from.after(1);
  // Always a line to write on after it: a section at the very end would leave nowhere to click.
  const last = $from.index(0) === editor.state.doc.childCount - 1;
  editor
    .chain()
    .focus()
    .insertContentAt(range, last ? [node, para()] : [node])
    .run();
}

/** The list of sections to choose from. `onPhoto` is the plain photo, which the editor adds its own way. */
export function SectionPicker({
  open,
  onClose,
  editor,
  photos,
  onPhoto,
}: {
  open: boolean;
  onClose: () => void;
  editor: Editor;
  photos: boolean;
  onPhoto: () => void;
}) {
  const pick = (run: () => void) => {
    onClose();
    // After the window has closed and handed the keyboard back, so the cursor ends up in the text.
    setTimeout(run, 0);
  };
  const row = (key: string, icon: ReactNode, name: string, about: string, run: () => void) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => pick(run)}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-hover"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sunken text-ink-2 [&_svg]:size-4.5">
          {icon}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium">{name}</span>
          <span className="block text-sm text-muted">{about}</span>
        </span>
      </button>
    </li>
  );
  return (
    <Modal open={open} onClose={onClose} title="Add a section">
      <ul className="-mx-2 grid gap-0.5 sm:grid-cols-2">
        {photos && row("photo", <ImageIcon />, "Photo", "One photo, normal, wide or full width.", onPhoto)}
        {CHOICES.filter((choice) => photos || !choice.photo).map((choice) =>
          row(choice.key, choice.icon, choice.name, choice.about, () => insertSection(editor, choice.make())),
        )}
      </ul>
    </Modal>
  );
}

// ── Starting points ──────────────────────────────────────────────────────────────────────────────────────────────

const split = (flip: boolean): DocNode => ({ type: "split", attrs: { picture: null, flip }, content: [para()] });
const quote = (): DocNode => ({ type: "pullQuote", attrs: { text: "", name: "" } });
const button = (label: string, href: string): DocNode => ({ type: "action", attrs: { label, href } });

/** A post laid out ahead of time, with every part empty. Empty parts never reach the site. */
export const STARTS: { name: string; about: string; doc: Doc }[] = [
  {
    name: "News post",
    about: "A few paragraphs, a photo beside them, and a button.",
    doc: { type: "doc", content: [para(), split(false), para(), button("Get in touch", "/contact/")] },
  },
  {
    name: "Project write-up",
    about: "Key facts, the job, before and after, what the customer said.",
    doc: {
      type: "doc",
      content: [
        facts("Location", "Year", "Type of work"),
        para(),
        heading("The job"),
        split(false),
        heading("What we did"),
        para(),
        { type: "photos", attrs: { pictures: [], compare: true } },
        quote(),
        button("Ask about a job like this", "/contact/"),
      ],
    },
  },
  {
    name: "Event announcement",
    about: "When and where at a glance, the details, and a button.",
    doc: {
      type: "doc",
      content: [facts("Date", "Time", "Place", "Cost"), para(), split(true), para(), button("Sign up", "")],
    },
  },
];
