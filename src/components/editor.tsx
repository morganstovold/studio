/**
 * The writing area for a post or an album's description: headings, bold, italic, lists, quotes, links, photos and
 * the sections of components/sections.tsx.
 * What it keeps is a document of those parts, never HTML (see lib/doc.ts for how it reaches a site).
 */
import Placeholder from "@tiptap/extension-placeholder";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import {
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Plus,
  Quote,
  Redo2,
  Undo2,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import type { Doc } from "~/db/schema.ts";
import { safeHref } from "~/lib/doc.ts";

import { sendPhotos } from "./content.tsx";
import { insertSection, SectionPicker, SECTIONS, STARTS, TokenContext } from "./sections.tsx";
import { Button, Field, Hint, Input, Modal } from "./ui.tsx";

const TOOL =
  "grid size-9 shrink-0 place-items-center rounded-lg text-ink-2 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/40 data-[disabled]:opacity-40 data-[pressed]:bg-accent/10 data-[pressed]:text-accent [&_svg]:size-4.5";
const WORDED =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium whitespace-nowrap text-ink-2 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/40 data-[disabled]:opacity-50 [&_svg]:size-4.5";
/** Keeps the place in the text: a click on a tool must not move the cursor out of the writing area. */
const stay = (event: { preventDefault: () => void }) => event.preventDefault();

/**
 * One tool in the row. With `active` given it is a switch that shows whether the text under the cursor has that
 * style; without, a plain button. The arrow keys move along the row, and Tab leaves it.
 */
function Tool({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint label={label}>
      {active === undefined ? (
        <ToolbarButton aria-label={label} disabled={disabled} onMouseDown={stay} onClick={onClick} className={TOOL}>
          {children}
        </ToolbarButton>
      ) : (
        <Toggle
          aria-label={label}
          pressed={active}
          disabled={disabled}
          onMouseDown={stay}
          onPressedChange={onClick}
          className={TOOL}
        >
          {children}
        </Toggle>
      )}
    </Hint>
  );
}

function Tools({
  editor,
  token,
  photos,
  picking,
  setPicking,
}: {
  editor: Editor;
  token: string;
  photos: boolean;
  picking: boolean;
  setPicking: (open: boolean) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      ul: e.isActive("bulletList"),
      ol: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    setAdding(true);
    await sendPhotos(token, files, (picture) => {
      insertSection(editor, { type: "picture", attrs: { ...picture, caption: null, size: "normal" } });
    });
    setAdding(false);
    if (file.current) file.current.value = "";
  };
  const href = safeHref(link?.includes(":") || link?.startsWith("/") ? link : `https://${link ?? ""}`);
  return (
    <>
      <Toolbar
        aria-label="Formatting"
        className="sticky top-14 z-10 -mx-1 flex items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-raised p-1 shadow-btn sm:flex-wrap sm:overflow-visible"
      >
        <Tool label="Heading" active={on.h2} onClick={() => run().toggleHeading({ level: 2 }).run()}>
          <Heading2 />
        </Tool>
        <Tool label="Smaller heading" active={on.h3} onClick={() => run().toggleHeading({ level: 3 }).run()}>
          <Heading3 />
        </Tool>
        <ToolbarSeparator className="mx-1 h-5 w-px shrink-0 bg-line" />
        <Tool label="Bold" active={on.bold} onClick={() => run().toggleBold().run()}>
          <Bold />
        </Tool>
        <Tool label="Italic" active={on.italic} onClick={() => run().toggleItalic().run()}>
          <Italic />
        </Tool>
        <Tool
          label={on.link ? "Change or remove the link" : "Link"}
          active={on.link}
          onClick={() => setLink((editor.getAttributes("link").href as string | undefined) ?? "")}
        >
          <Link2 />
        </Tool>
        <ToolbarSeparator className="mx-1 h-5 w-px shrink-0 bg-line" />
        <Tool label="List" active={on.ul} onClick={() => run().toggleBulletList().run()}>
          <List />
        </Tool>
        <Tool label="Numbered list" active={on.ol} onClick={() => run().toggleOrderedList().run()}>
          <ListOrdered />
        </Tool>
        <Tool label="Quote" active={on.quote} onClick={() => run().toggleBlockquote().run()}>
          <Quote />
        </Tool>
        {photos && (
          <>
            <ToolbarSeparator className="mx-1 h-5 w-px shrink-0 bg-line" />
            <ToolbarButton
              disabled={adding}
              onMouseDown={stay}
              onClick={() => file.current?.click()}
              className={WORDED}
            >
              {adding ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              {adding ? "Adding…" : "Photo"}
            </ToolbarButton>
          </>
        )}
        <ToolbarButton onMouseDown={stay} onClick={() => setPicking(true)} className={WORDED}>
          <Plus />
          Add section
        </ToolbarButton>
        <span className="hidden flex-1 sm:block" />
        <Tool label="Undo" disabled={!on.undo} onClick={() => run().undo().run()}>
          <Undo2 />
        </Tool>
        <Tool label="Redo" disabled={!on.redo} onClick={() => run().redo().run()}>
          <Redo2 />
        </Tool>
      </Toolbar>
      {photos && (
        <input
          ref={file}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => void add(event.target.files)}
        />
      )}
      <SectionPicker
        open={picking}
        onClose={() => setPicking(false)}
        editor={editor}
        photos={photos}
        onPhoto={() => file.current?.click()}
      />
      <Modal
        open={link !== null}
        onClose={() => setLink(null)}
        title="Link"
        footer={
          <>
            {on.link && (
              <Button
                onClick={() => {
                  run().extendMarkRange("link").unsetLink().run();
                  setLink(null);
                }}
              >
                Remove the link
              </Button>
            )}
            <Button
              look="primary"
              disabled={!link || !href}
              onClick={() => {
                if (href) run().extendMarkRange("link").setLink({ href }).run();
                setLink(null);
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <Field
          label="Where it goes"
          hint="A web address, or a page of your own site such as /contact/. Select the words first, then add the link."
        >
          <Input
            value={link ?? ""}
            placeholder="https://"
            onChange={(event) => setLink(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !href) return;
              event.preventDefault();
              run().extendMarkRange("link").setLink({ href }).run();
              setLink(null);
            }}
          />
        </Field>
      </Modal>
    </>
  );
}

/**
 * `doc` is read once, when the editor opens; after that the editor holds the text and tells `onChange`.
 * Give it a `key` to load a different document (a restored version).
 */
export function Writer({
  doc,
  token,
  photos = true,
  placeholder,
  onChange,
}: {
  doc: Doc;
  token: string;
  photos?: boolean;
  placeholder: string;
  onChange: (doc: Doc) => void;
}) {
  const [picking, setPicking] = useState(false);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        strike: false,
        underline: false,
        link: { openOnClick: false, autolink: true, protocols: ["http", "https", "mailto", "tel"] },
      }),
      Placeholder.configure({
        // The first line of an empty page says what to write; any other empty line says how to add a section.
        placeholder: ({ editor: e, node }) =>
          e.isEmpty ? placeholder : node.type.name === "paragraph" ? "Write, or type / to add a section" : "",
      }),
      ...SECTIONS,
    ],
    content: doc,
    editorProps: {
      attributes: { class: "prose-edit min-h-[40vh] outline-none", "aria-label": "Text" },
      // "/" on an empty line of its own opens the list of sections. Anywhere else it is a slash.
      // Read from the text as it arrives, not from a key: a phone's keyboard sends no key for it.
      handleTextInput: (view, _from, _to, text) => {
        if (text !== "/") return false;
        const { $from, empty } = view.state.selection;
        if (!empty || $from.depth !== 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0)
          return false;
        setPicking(true);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getJSON() as Doc),
  });
  const blank = useEditorState({ editor, selector: ({ editor: e }) => e?.isEmpty ?? false });
  if (!editor) return null;
  return (
    <TokenContext.Provider value={token}>
      <Tools editor={editor} token={token} photos={photos} picking={picking} setPicking={setPicking} />
      {photos && blank && (
        <div className="mt-4 rounded-xl border border-dashed border-line-2 p-3">
          <p className="text-sm text-muted">Start writing below, or begin from a layout:</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {STARTS.map((start) => (
              <button
                key={start.name}
                type="button"
                onClick={() => editor.chain().setContent(start.doc, { emitUpdate: true }).focus("start").run()}
                className="rounded-lg border border-line px-3 py-2 text-left hover:bg-hover"
              >
                <span className="block text-sm font-medium">{start.name}</span>
                <span className="block text-xs text-muted">{start.about}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <EditorContent editor={editor} className="mt-4" />
    </TokenContext.Provider>
  );
}
