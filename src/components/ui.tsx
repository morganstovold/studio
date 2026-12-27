import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { Button as UiButton } from "@ui-sdk/react/button";
import { Calendar, CalendarGrid, CalendarHeading, CalendarNext, CalendarPrevious } from "@ui-sdk/react/calendar";
import { Checkbox as UiCheckbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Field as UiField, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Input as UiInput } from "@ui-sdk/react/input";
import { Menu as UiMenu, MenuContent, MenuItem as UiMenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover as UiPopover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger } from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Textarea as UiTextarea } from "@ui-sdk/react/textarea";
import { Toast, ToastClose, ToastRegion, ToastTitle, toast as sdkToast } from "@ui-sdk/react/toast";
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ui-sdk/react/tooltip";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  Loader2,
  Minus,
  X,
} from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { DAY, dateInput, day, fromDateInput } from "~/lib/format.ts";
import type { Tone } from "~/lib/plans.ts";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

// ── Messages ─────────────────────────────────────────────────────────────────────────────────────

export function toast(text: string, bad = false) {
  if (bad) sdkToast.error(text, { duration: 8000 });
  else sdkToast.success(text, { duration: 3000 });
}

export function Toasts() {
  return (
    <ToastRegion className="toasts" side="bottom" align="end" maxVisible={3}>
      {(item) => (
        <Toast className="toast rounded-xl bg-raised text-sm text-ink shadow-float">
          <div className="flex items-start gap-2.5 py-3 pr-2 pl-3">
            {item.type === "error" ? (
              <CircleAlert className="mt-px size-4.5 shrink-0 text-red-fg" />
            ) : (
              <CircleCheck className="mt-px size-4.5 shrink-0 text-accent" />
            )}
            <ToastTitle className="min-w-0 flex-1 leading-5 font-medium break-words" />
            <ToastClose
              aria-label="Dismiss"
              className="flex size-5 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
            >
              <X className="size-3.5" />
            </ToastClose>
          </div>
        </Toast>
      )}
    </ToastRegion>
  );
}

/** Our own messages are written for people. A failed form check arrives as a list, so pick its first line. */
export function problemText(error: unknown): string {
  const text = error instanceof Error ? error.message : "";
  if (text.startsWith("[")) {
    try {
      const first = (JSON.parse(text) as { message?: string }[])[0]?.message;
      if (first) return first;
    } catch {
      // Not a list after all.
    }
  }
  return text || "Something went wrong. Try again.";
}

/** Runs a change, then refreshes everything on screen. Problems show as a message. */
export function useAct<In, Out>(
  fn: (input: In) => Promise<Out>,
  options: { done?: string | ((out: Out) => string); after?: (out: Out, input: In) => void } = {},
) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (out, input) => {
      void queries.invalidateQueries();
      if (options.done) toast(typeof options.done === "string" ? options.done : options.done(out));
      options.after?.(out, input);
    },
    onError: (error) => {
      void queries.invalidateQueries();
      toast(problemText(error), true);
    },
  });
}

// ── Pieces ───────────────────────────────────────────────────────────────────────────────────────

const BUTTON = {
  plain: "border border-line-2 bg-raised text-ink shadow-btn hover:bg-hover",
  primary: "border border-transparent bg-accent text-on-accent shadow-btn hover:bg-accent-2",
  ghost: "border border-transparent text-ink-2 hover:bg-hover hover:text-ink data-[open]:bg-hover",
  danger: "border border-transparent bg-red-bg text-red-fg hover:brightness-95",
};
export type ButtonLook = keyof typeof BUTTON;
type Look = ButtonLook;
const buttonClass = (look: Look, iconOnly: boolean, className?: string) =>
  cx(
    "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg text-sm leading-none font-medium whitespace-nowrap transition-colors duration-100 select-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
    BUTTON[look],
    iconOnly ? "w-8" : "px-3 has-[>svg:first-child]:pl-2.5",
    className,
  );

/** A short hint that names an icon, shown on hover and keyboard focus. */
export function Hint({ label, keys, children }: { label: string; keys?: string; children: ReactElement }) {
  return (
    <Tooltip delay={350} type="label" {...(keys ? { shortcut: keys } : {})}>
      <TooltipTrigger render={children} />
      <TooltipContent
        sideOffset={6}
        className="m-0 flex items-center gap-2 rounded-md border-0 bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-surface shadow-float"
      >
        {label}
        {keys && <TooltipShortcut className="opacity-65" />}
      </TooltipContent>
    </Tooltip>
  );
}

export function Button({
  look = "plain",
  busy,
  icon,
  children,
  className,
  "aria-label": label,
  ...rest
}: Omit<ComponentProps<typeof UiButton>, "type" | "className" | "children"> & {
  children?: ReactNode;
  className?: string | undefined;
  type?: "button" | "submit" | "reset";
  look?: Look;
  busy?: boolean | undefined;
  icon?: ReactNode;
}) {
  const button = (
    <UiButton
      type="button"
      {...rest}
      {...(label ? { "aria-label": label } : {})}
      disabled={rest.disabled || busy || false}
      className={buttonClass(look, !children, className)}
    >
      {busy ? <Loader2 className="animate-spin" /> : icon}
      {children}
    </UiButton>
  );
  return !children && label ? <Hint label={label}>{button}</Hint> : button;
}

/** A link that looks like a button. `to` is a screen in Studio, `href` any other address. */
export function ButtonLink({
  look = "plain",
  icon,
  children,
  className,
  to,
  search,
  href,
  newTab,
}: {
  look?: Look;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  newTab?: boolean;
} & ({ to: string; search?: Record<string, string>; href?: never } | { href: string; to?: never; search?: never })) {
  if (to)
    return (
      <Link to={to} search={search ?? {}} className={buttonClass(look, false, className)}>
        {icon}
        {children}
      </Link>
    );
  return (
    <a
      href={href}
      {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}
      className={buttonClass(look, false, className)}
    >
      {icon}
      {children}
    </a>
  );
}

const TONE: Record<Tone, string> = {
  gray: "bg-gray-bg text-gray-fg",
  blue: "bg-blue-bg text-blue-fg",
  violet: "bg-violet-bg text-violet-fg",
  amber: "bg-amber-bg text-amber-fg",
  green: "bg-green-bg text-green-fg",
  red: "bg-red-bg text-red-fg",
  cyan: "bg-cyan-bg text-cyan-fg",
  pink: "bg-pink-bg text-pink-fg",
};
const DOT: Record<Tone, string> = {
  gray: "bg-gray-fg/60",
  blue: "bg-[#3b82f6]",
  violet: "bg-[#8b6cf0]",
  amber: "bg-[#eda522]",
  green: "bg-[#2fae6b]",
  red: "bg-[#e5574c]",
  cyan: "bg-[#22a9c4]",
  pink: "bg-[#e0589b]",
};
export const Dot = ({ tone }: { tone: Tone }) => <span className={cx("size-2 shrink-0 rounded-full", DOT[tone])} />;

export function Tag({ tone = "gray", children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span
      className={cx(
        "inline-flex h-[22px] max-w-full items-center gap-1.5 rounded-md px-1.5 text-xs font-medium whitespace-nowrap",
        TONE[tone],
      )}
    >
      {dot && <Dot tone={tone} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

const HUES: Tone[] = ["blue", "violet", "amber", "green", "cyan", "pink", "red"];
export function Avatar({ name, round, size = 20 }: { name: string; round?: boolean; size?: number }) {
  let sum = 0;
  for (const c of name) sum = (sum * 31 + c.charCodeAt(0)) % 997;
  const letters = round
    ? name
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
    : name.replace(/^the\s+/i, "")[0];
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: round ? size * 0.42 : size * 0.52 }}
      className={cx(
        "inline-flex shrink-0 items-center justify-center font-semibold uppercase",
        round ? "rounded-full" : "rounded-[28%]",
        TONE[HUES[sum % HUES.length]!],
      )}
    >
      {letters}
    </span>
  );
}

const FIELD =
  "w-full rounded-lg border border-line-2 bg-raised px-2.5 text-base text-ink shadow-btn outline-none hover:border-muted/60 focus:border-accent focus:ring-3 focus:ring-accent/15 disabled:opacity-60 data-[open]:border-accent";
export const Input = ({
  className,
  ...rest
}: Omit<ComponentProps<typeof UiInput>, "className"> & { className?: string }) => (
  <UiInput {...rest} className={cx(FIELD, "h-8.5", className)} />
);
export const Textarea = ({
  className,
  ...rest
}: Omit<ComponentProps<typeof UiTextarea>, "className"> & { className?: string }) => (
  <UiTextarea {...rest} className={cx(FIELD, "block resize-y py-2 leading-relaxed", className)} />
);

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <UiField className="block">
      <FieldLabel className="mb-1.5 block w-fit text-sm font-medium text-ink-2">{label}</FieldLabel>
      {children}
      {hint && <FieldDescription className="mt-1.5 text-xs leading-relaxed text-muted">{hint}</FieldDescription>}
    </UiField>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean | undefined;
}) {
  return (
    <Switch
      checked={on}
      onCheckedChange={(next) => onChange(next)}
      aria-label={label}
      disabled={disabled ?? false}
      className="relative h-[18px] w-8 shrink-0 rounded-full bg-muted/45 p-0.5 data-[checked]:bg-accent data-[disabled]:opacity-50"
    >
      <SwitchThumb className="block size-3.5 rounded-full bg-white shadow-sm transition-transform duration-100 data-[checked]:translate-x-3.5" />
    </Switch>
  );
}

export function Checkbox({
  on,
  some,
  onChange,
  label,
  round,
}: {
  on: boolean;
  /** Part of what it stands for is selected. */
  some?: boolean;
  onChange: (on: boolean) => void;
  label: string;
  round?: boolean;
}) {
  return (
    <UiCheckbox
      checked={some && !on ? "indeterminate" : on}
      onCheckedChange={(next) => onChange(next === true)}
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      className={cx(
        "relative flex size-4 shrink-0 items-center justify-center border border-muted/55 bg-raised p-0 text-on-accent after:absolute after:-inset-2 hover:border-muted data-[checked]:border-accent data-[checked]:bg-accent data-[indeterminate]:border-accent data-[indeterminate]:bg-accent",
        round ? "rounded-full" : "rounded-[5px]",
      )}
    >
      <CheckboxIndicator className="flex">
        {some && !on ? <Minus className="size-3" strokeWidth={3} /> : <Check className="size-3" strokeWidth={3} />}
      </CheckboxIndicator>
    </UiCheckbox>
  );
}

/** A few choices that are all visible. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: readonly { readonly value: T; readonly label: ReactNode }[];
  onPick: (value: T) => void;
}) {
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      onValueChange={(next) => next && onPick(next as T)}
      className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-hover p-0.5"
    >
      {options.map((o) => (
        <SegmentedControlItem
          key={o.value}
          value={o.value}
          className="flex h-6 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-muted hover:text-ink data-[checked]:bg-[light-dark(#fff,#3d3a35)] data-[checked]:text-ink data-[checked]:shadow-card [&_svg]:size-3.5"
        >
          {o.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

// ── Menus and windows ────────────────────────────────────────────────────────────────────────────

const ITEM =
  "flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none select-none data-[highlighted]:bg-hover data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted";
/** Popups render in place, so a press inside one must not reach the row or card around it. */
const contained = {
  onClick: (e: SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: SyntheticEvent) => e.stopPropagation(),
};

export function Menu({
  trigger,
  children,
  align = "end",
}: {
  trigger: ReactElement;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <UiMenu>
      <MenuTrigger render={trigger} />
      <MenuContent {...contained} align={align} sideOffset={4} className="float max-h-80 min-w-48 overflow-y-auto">
        {children}
      </MenuContent>
    </UiMenu>
  );
}

export function MenuItem({
  icon,
  children,
  onSelect,
  danger,
  checked,
  disabled,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
}) {
  return (
    <UiMenuItem
      disabled={disabled ?? false}
      destructive={danger ?? false}
      onSelect={() => onSelect()}
      className={cx(ITEM, danger && "text-red-fg [&_svg]:text-red-fg!")}
    >
      {icon}
      <span className="flex-1 truncate">{children}</span>
      {checked && <Check className="text-accent!" />}
    </UiMenuItem>
  );
}
export const MenuLine = () => <MenuSeparator className="mx-1 my-1 h-px border-0 bg-line" />;

export function Popover({
  trigger,
  children,
  className,
  open,
  onOpen,
}: {
  trigger: ReactElement;
  children: ReactNode;
  className?: string;
  open?: boolean;
  onOpen?: (open: boolean) => void;
}) {
  return (
    <UiPopover {...(open === undefined ? {} : { open })} onOpenChange={(next) => onOpen?.(next)}>
      <PopoverTrigger render={trigger} />
      <PopoverContent {...contained} align="start" sideOffset={4} className={cx("float", className ?? "p-3")}>
        {children}
      </PopoverContent>
    </UiPopover>
  );
}

interface Choice {
  readonly value: string;
  readonly label: string;
  readonly tone?: Tone;
}
/** A value that opens its list of choices when pressed: a colored tag, or a form control when `plain`. */
export function Pick({
  value,
  options,
  onPick,
  label,
  plain,
}: {
  value: string | null;
  options: readonly Choice[];
  onPick: (value: string) => void;
  label: string;
  plain?: boolean;
}) {
  const now = options.find((o) => o.value === value);
  return (
    <Select
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      value={value}
      onValueChange={(next) => next !== null && next !== value && onPick(next as string)}
    >
      <SelectTrigger
        {...(plain ? {} : { "aria-label": label })}
        onClick={(e: SyntheticEvent) => e.stopPropagation()}
        className={
          plain
            ? cx(FIELD, "flex h-8.5 items-center justify-between gap-2 text-left")
            : "-mx-1 inline-flex max-w-full rounded-lg p-1 hover:bg-hover"
        }
      >
        {plain ? (
          <>
            <span className={cx("truncate", !now && "text-muted")}>{now?.label ?? "Choose"}</span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted" />
          </>
        ) : now ? (
          <Tag tone={now.tone ?? "gray"}>{now.label}</Tag>
        ) : (
          <span className="text-sm text-muted">Set {label.toLowerCase()}</span>
        )}
      </SelectTrigger>
      <SelectContent
        {...contained}
        align="start"
        sideOffset={4}
        className={cx("float max-h-80 overflow-y-auto", plain ? "w-(--anchor-width)" : "min-w-44")}
      >
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className={ITEM}>
            <span className="flex min-w-0 flex-1">
              {o.tone ? <Tag tone={o.tone}>{o.label}</Tag> : <span className="truncate">{o.label}</span>}
            </span>
            <SelectItemIndicator className="flex">
              <Check className="text-accent!" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const soon = (days: number) => fromDateInput(dateInput(Date.now() + days * DAY));

/**
 * A day, chosen from a calendar. `plain` makes it look like a form control. `past` is for a day that has already
 * happened (a payment, a signature): its shortcuts are today and yesterday instead of tomorrow and next week.
 */
export function DatePick({
  value,
  onPick,
  label,
  plain,
  past,
}: {
  value: number | null;
  onPick: (value: number | null) => void;
  label: string;
  plain?: boolean;
  past?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pick = (next: number | null) => {
    setOpen(false);
    onPick(next);
  };
  return (
    <Popover
      open={open}
      onOpen={setOpen}
      className="w-fit p-2"
      trigger={
        <button
          type="button"
          aria-label={value ? `${label}: ${day(value)}` : label}
          className={cx(
            plain
              ? cx(FIELD, "flex h-8.5 items-center gap-2 text-left")
              : "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted hover:bg-hover",
            "[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted",
          )}
        >
          <CalendarDays />
          <span className={cx("whitespace-nowrap", plain && !value && "text-muted")}>
            {value ? day(value) : plain ? "Choose a day" : "Set date"}
          </span>
        </button>
      }
    >
      <Calendar
        value={value ? dateInput(value) : null}
        onValueChange={(next) => typeof next === "string" && pick(fromDateInput(next))}
        className="calendar"
      >
        <div className="flex items-center justify-between pb-1">
          <CalendarHeading className="pl-2 text-sm font-semibold" />
          <span className="flex">
            <CalendarPrevious aria-label="Previous month" className="rounded-md p-1.5 text-muted hover:bg-hover">
              <ChevronLeft className="size-4" />
            </CalendarPrevious>
            <CalendarNext aria-label="Next month" className="rounded-md p-1.5 text-muted hover:bg-hover">
              <ChevronRight className="size-4" />
            </CalendarNext>
          </span>
        </div>
        <CalendarGrid className="text-center [&_td]:p-0 [&_th]:h-7 [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted" />
      </Calendar>
      <div className="mt-1 flex gap-1 border-t border-line pt-2">
        <Button look="ghost" className="h-7 px-2" onClick={() => pick(soon(past ? 0 : 1))}>
          {past ? "Today" : "Tomorrow"}
        </Button>
        <Button look="ghost" className="h-7 px-2" onClick={() => pick(soon(past ? -1 : 7))}>
          {past ? "Yesterday" : "In a week"}
        </Button>
        {value && (
          <Button look="ghost" className="ml-auto h-7 px-2" onClick={() => pick(null)}>
            Clear
          </Button>
        )}
      </div>
    </Popover>
  );
}

/** True inside a window. A window opened from there stacks on top and offers a way back. */
const Stacked = createContext(false);

const Presence = createContext<{ here: boolean; gone: () => void } | null>(null);

/** Put a window that comes and goes in here: it plays its exit and leaves the stack before it is removed. */
export function Leaving({ children }: { children: ReactNode }) {
  const here = Boolean(children);
  const [last, setLast] = useState<ReactNode>(null);
  if (here && last !== children) setLast(children);
  return <Presence value={{ here, gone: () => setLast(null) }}>{here ? children : last}</Presence>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean | "full";
  footer?: ReactNode;
}) {
  const stacked = use(Stacked);
  const presence = use(Presence);
  const body = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open={open && presence?.here !== false}
      onOpenChange={(next) => !next && onClose()}
      onOpenChangeComplete={(next) => !next && presence?.gone()}
      presentation="dialog"
    >
      <DialogBackdrop className="veil" />
      <DialogContent
        {...contained}
        // Outside the form it was opened from: a form inside a form reloads the page when submitted.
        {...(stacked && { container: document.body })}
        aria-describedby={undefined}
        // The first field, not the Back or Close button above it.
        initialFocus={() =>
          body.current?.querySelector<HTMLElement>("input, textarea, button") ?? body.current?.parentElement ?? null
        }
        className={cx(
          "window top-[12vh] max-h-[78vh]",
          wide === "full" ? "max-w-6xl" : wide ? "max-w-3xl" : "max-w-lg",
        )}
      >
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line px-2">
          {stacked && (
            <DialogClose className={buttonClass("ghost", false, "h-8 px-2! text-muted")}>
              <ArrowLeft />
              Back
            </DialogClose>
          )}
          <DialogTitle className={cx("min-w-0 flex-1 truncate font-semibold", stacked ? "pl-1" : "pl-2")}>
            {title}
          </DialogTitle>
          {!stacked && (
            <DialogClose aria-label="Close" className={buttonClass("ghost", true)}>
              <X />
            </DialogClose>
          )}
        </div>
        <Presence value={null}>
          <Stacked value>
            <div ref={body} className="min-h-0 flex-1 overflow-y-auto p-4">
              {children}
            </div>
            {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-line p-2.5">{footer}</div>}
          </Stacked>
        </Presence>
      </DialogContent>
    </Dialog>
  );
}

/** A window without the usual header, for search. Windows opened inside it stack the same way. */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()} presentation="dialog">
      <DialogBackdrop className="veil" />
      <DialogContent {...contained} aria-describedby={undefined} className="window top-[12vh] max-w-xl">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Stacked value>{children}</Stacked>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before something that cannot be undone. */
export function Confirm({
  open,
  onClose,
  title,
  text,
  action,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  action: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogBackdrop className="veil" />
      <AlertDialogContent {...contained} className="window top-[22vh] max-w-md">
        <div className="p-5">
          <AlertDialogTitle className="text-base font-semibold">{title}</AlertDialogTitle>
          <AlertDialogDescription className="mt-2 text-sm leading-relaxed text-ink-2">{text}</AlertDialogDescription>
        </div>
        <div className="flex justify-end gap-2 border-t border-line p-2.5">
          <AlertDialogClose className={buttonClass("plain", false)}>Cancel</AlertDialogClose>
          <AlertDialogClose value="confirm" onClick={onConfirm} className={buttonClass("danger", false)}>
            {action}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Text that turns into a box when pressed. Enter or leaving saves, Escape puts it back. */
export function Editable({
  value,
  onSave,
  label,
  placeholder,
  type = "text",
  className,
  show,
}: {
  value: string | null | undefined;
  onSave: (value: string) => void;
  label: string;
  placeholder?: string;
  type?: string;
  className?: string;
  show?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value ?? "");
  const cancelled = useRef(false);
  const inputId = useId();
  useEffect(() => {
    if (!editing) setText(value ?? "");
  }, [value, editing]);
  if (!editing) {
    return (
      <button
        type="button"
        aria-label={`Edit ${label.toLowerCase()}`}
        onClick={() => {
          cancelled.current = false;
          setEditing(true);
        }}
        className={cx(
          "-mx-1.5 block min-h-7 max-w-[calc(100%+0.75rem)] min-w-16 truncate rounded-md px-1.5 py-0.5 text-left hover:bg-hover",
          className,
        )}
      >
        {value ? (
          (show ?? value)
        ) : (
          <span className="font-normal text-muted">{placeholder ?? `Set ${label.toLowerCase()}`}</span>
        )}
      </button>
    );
  }
  return (
    <input
      id={inputId}
      // oxlint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      aria-label={label}
      type={type}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => type === "text" && e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setEditing(false);
        if (!cancelled.current && text.trim() !== (value ?? "")) onSave(text.trim());
      }}
      className={cx(
        "-mx-1.5 block min-h-7 w-[calc(100%+0.75rem)] rounded-md bg-surface px-1.5 py-0.5 ring-2 ring-accent outline-none",
        className,
      )}
    />
  );
}

export function Empty({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-16 text-center">
      {icon && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-xl text-muted shadow-card [&_svg]:size-4.5">
          {icon}
        </div>
      )}
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-1 text-sm leading-relaxed text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Grey bars where the content will be. Shown only when loading takes long enough to notice. */
/** A grey block standing in for something still loading, in the shape of what is coming. */
export const Skeleton = ({ className }: { className?: string }) => (
  <span aria-hidden className={cx("block animate-pulse rounded-md bg-hover", className)} />
);

/** Visitor numbers on their way: two totals, a chart, two lists. */
export function VisitorsLoading() {
  return (
    <output className="block" aria-label="Loading visitor numbers">
      <span className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
      </span>
      <span className="mt-6 flex h-32 items-end gap-1">
        {[40, 65, 30, 80, 55, 70, 45, 90, 60, 35, 75, 50, 85, 41].map((height) => (
          <span
            key={height}
            aria-hidden
            className="block flex-1 animate-pulse rounded-t-sm bg-hover"
            style={{ height: `${height}%` }}
          />
        ))}
      </span>
      <span className="mt-6 grid gap-6 sm:grid-cols-2">
        {[0, 1].map((column) => (
          <span key={column} className="block space-y-2.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3.5 w-3/5" />
          </span>
        ))}
      </span>
    </output>
  );
}

export function Loading() {
  return (
    <output className="block animate-late space-y-3 p-4" aria-label="Loading">
      {[62, 48, 70, 40, 56].map((width) => (
        <span key={width} className="flex items-center gap-3">
          <span className="size-5 rounded-md bg-hover" />
          <span className="h-3 rounded bg-hover" style={{ width: `${width}%` }} />
        </span>
      ))}
    </output>
  );
}

export const Failed = ({ error }: { error: unknown }) => (
  <Empty title="This could not be loaded">{problemText(error)}</Empty>
);
