import { Braces } from "lucide-react";
import { useMemo, useRef } from "react";

import { agreementPieces, FIELDS, type FieldName, fillAgreement, pricesTyped, type Values } from "~/lib/agreement.ts";

import { Button, cx, Menu, MenuItem } from "./ui.tsx";

/** Wording on the left, what the client reads on the right. Fields fill themselves in as you type. */
export function AgreementEditor({
  body,
  values,
  onChange,
  className,
}: {
  body: string;
  values: Values;
  onChange: (body: string) => void;
  className?: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const pieces = useMemo(() => agreementPieces(body, values), [body, values]);
  const { missing, unknown } = useMemo(() => fillAgreement(body, values), [body, values]);
  const insert = (name: FieldName) => {
    const at = box.current;
    if (!at) return;
    at.setRangeText(`{{${name}}}`, at.selectionStart, at.selectionEnd, "end");
    onChange(at.value);
    at.focus();
  };
  return (
    <div className={className}>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col" aria-label="Wording">
          <div className="mb-2 flex h-8 items-center justify-between">
            <h3 className="text-sm font-medium text-ink-2">Wording</h3>
            <Menu trigger={<Button icon={<Braces />}>Insert field</Button>}>
              {(Object.keys(FIELDS) as FieldName[]).map((name) => (
                <MenuItem key={name} onSelect={() => insert(name)}>
                  {FIELDS[name]}
                </MenuItem>
              ))}
            </Menu>
          </div>
          <textarea
            ref={box}
            aria-label="Agreement wording"
            value={body}
            onChange={(e) => onChange(e.target.value)}
            className="h-[46vh] w-full resize-none rounded-lg border border-line-2 bg-raised p-4 text-sm leading-relaxed outline-none focus:border-accent"
          />
        </section>
        <section className="flex min-w-0 flex-col" aria-label="Preview">
          <div className="mb-2 flex h-8 items-center">
            <h3 className="text-sm font-medium text-ink-2">What they read</h3>
          </div>
          <div
            // Keyboard users need to be able to scroll the text.
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className="h-[46vh] overflow-y-auto rounded-lg bg-sunken p-4 text-sm leading-relaxed break-words whitespace-pre-wrap"
          >
            {pieces.map((p, at) =>
              p.field ? (
                <mark
                  key={at}
                  title={p.name}
                  className={cx(
                    "rounded px-0.5",
                    p.field === "filled" ? "bg-accent-soft text-accent" : "bg-red-bg text-red-fg",
                  )}
                >
                  {p.text}
                </mark>
              ) : (
                p.text
              ),
            )}
          </div>
        </section>
      </div>
      <div className="mt-3 space-y-1 text-sm" aria-live="polite">
        {unknown.map((name) => (
          <p key={name} className="text-red-fg">
            There is no field called {`{{${name}}}`}.
          </p>
        ))}
        {missing.length > 0 && (
          <p className="text-red-fg">
            Nothing to fill in yet for: {missing.map((name) => FIELDS[name as FieldName].toLowerCase()).join(", ")}.
          </p>
        )}
        {pricesTyped(body) && (
          <p className="text-amber-fg">
            A price field was removed. Stripe still charges {values["plan price"]} and {values["setup price"]} for
            setup.
          </p>
        )}
      </div>
    </div>
  );
}
