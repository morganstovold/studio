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
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/react/drawer";
import { Field as UiField, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { Input as UiInput } from "@ui-sdk/react/input";
import { Menu as UiMenu, MenuContent, MenuItem as UiMenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import {
  Pagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
} from "@ui-sdk/react/pagination";
import { PasswordInput, PasswordInputControl, PasswordInputToggle } from "@ui-sdk/react/password-input";
import { Popover as UiPopover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger } from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Tabs as UiTabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Textarea as UiTextarea } from "@ui-sdk/react/textarea";
import { TimeInput } from "@ui-sdk/react/time-input";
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
  Eye,
  EyeOff,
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
  useSyncExternalStore,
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
  const act = useMutation({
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
  const found = problemsOf(act.error);
  /** What the server said was wrong with one field of what was sent, for that field's `error`. */
  const problem = (field: string) =>
    found.find((one) => one.path.at(-1) === field || one.path.join(".") === field)?.message;
  return { ...act, problem };
}

/** A failed form check arrives as a list, each line naming the field it is about. Anything else names no field. */
export function problemsOf(error: unknown): { path: string[]; message: string }[] {
  const text = error instanceof Error ? error.message : "";
  if (!text.startsWith("[")) return [];
  try {
    const list = JSON.parse(text) as { path?: unknown; message?: unknown }[];
    return list.flatMap((one) =>
      typeof one.message === "string" && Array.isArray(one.path)
        ? [{ path: one.path.map(String), message: one.message }]
        : [],
    );
  } catch {
    return [];
  }
}

// ── Pieces ───────────────────────────────────────────────────────────────────────────────────────

const BUTTON = {
  plain: "border border-line-2 bg-raised text-ink shadow-btn hover:bg-hover",
  primary: "border border-transparent bg-accent text-on-accent shadow-btn hover:bg-accent-2",
  ghost: "border border-transparent text-ink-2 hover:bg-hover hover:text-ink data-[open]:bg-hover",
  danger: "border border-transparent bg-red-bg text-red-fg hover:brightness-95",
  /** Sits on top of a photo. */
  over: "rounded-full! border border-transparent bg-black/60 text-white hover:bg-black/80",
};
export type ButtonLook = keyof typeof BUTTON;
type Look = ButtonLook;
const buttonClass = (look: Look, iconOnly: boolean, className?: string, small?: boolean) =>
  cx(
    "inline-flex shrink-0 items-center justify-center gap-1.5 text-sm leading-none font-medium whitespace-nowrap transition-colors duration-100 select-none disabled:opacity-50 [&_svg]:shrink-0",
    small ? "h-6 rounded-md [&_svg]:size-3.5" : "h-8 rounded-lg [&_svg]:size-4",
    BUTTON[look],
    iconOnly ? (small ? "w-6" : "w-8") : small ? "px-2" : "px-3 has-[>svg:first-child]:pl-2.5",
    className,
  );

/** A short hint that names an icon, shown on hover and keyboard focus. */
export function Hint({
  label,
  keys,
  about,
  children,
}: {
  label: string;
  keys?: string;
  /** The words say more about something that already has a name, and may run over several lines. */
  about?: boolean;
  children: ReactElement;
}) {
  return (
    <Tooltip delay={350} type={about ? "description" : "label"} {...(keys ? { shortcut: keys } : {})}>
      <TooltipTrigger render={children} />
      <TooltipContent
        sideOffset={6}
        className={cx(
          "m-0 flex items-center gap-2 rounded-md border-0 bg-ink px-2 py-1 text-xs font-medium text-surface shadow-float",
          about ? "max-w-xs leading-relaxed whitespace-pre-line" : "whitespace-nowrap",
        )}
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
  small,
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
  /** For a tight spot: beside a file's name, in a row of a list. */
  small?: boolean;
}) {
  const button = (
    <UiButton
      type="button"
      {...rest}
      {...(label ? { "aria-label": label } : {})}
      disabled={rest.disabled || busy || false}
      className={buttonClass(look, !children, className, small)}
    >
      {busy ? <Loader2 className="animate-spin" /> : icon}
      {children}
    </UiButton>
  );
  return !children && label ? <Hint label={label}>{button}</Hint> : button;
}

const WORDS = {
  muted: "text-muted hover:text-ink",
  ink: "text-ink",
  accent: "text-accent",
};
/**
 * An action written as words: in a sentence, under a list, beside a heading. It takes the size of the text around it.
 * `line` keeps it underlined; without it the line shows on hover.
 */
export function TextButton({
  tone = "muted",
  line,
  busy,
  icon,
  children,
  className,
  ...rest
}: Omit<ComponentProps<typeof UiButton>, "type" | "className" | "children"> & {
  children: ReactNode;
  className?: string | undefined;
  tone?: keyof typeof WORDS;
  line?: boolean;
  busy?: boolean | undefined;
  icon?: ReactNode;
}) {
  return (
    <UiButton
      type="button"
      {...rest}
      disabled={rest.disabled || busy || false}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-sm text-left underline-offset-3 disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
        WORDS[tone],
        line ? "underline decoration-line-2" : "hover:underline",
        className,
      )}
    >
      {icon}
      {children}
    </UiButton>
  );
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
  "w-full rounded-lg border border-line-2 bg-raised px-2.5 text-base text-ink shadow-btn outline-none hover:border-muted/60 focus:border-accent focus:ring-3 focus:ring-accent/15 disabled:opacity-60 data-[open]:border-accent data-[invalid]:border-red-fg data-[invalid]:focus:ring-red-fg/15";
/** The same box drawn around a control that has parts inside it: the box takes the ring when the part has focus. */
const BOX =
  "flex h-8.5 w-full items-center rounded-lg border border-line-2 bg-raised text-base text-ink shadow-btn hover:border-muted/60 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/15 data-[disabled]:opacity-60 has-[[data-invalid]]:border-red-fg has-[[data-invalid]]:focus-within:ring-red-fg/15";
const INSIDE = "h-full min-w-0 flex-1 rounded-lg bg-transparent px-2.5 outline-none placeholder:text-muted";
/** `bare` leaves the box off, for text typed straight onto the page: a title, a subject line, a note. */
export const Input = ({
  className,
  bare,
  ...rest
}: Omit<ComponentProps<typeof UiInput>, "className"> & { className?: string; bare?: boolean }) => (
  <UiInput
    {...rest}
    className={bare ? cx("bg-transparent outline-none", className) : cx(FIELD, "h-8.5", className)}
  />
);
/** `autoResize` grows it with what is typed, between its `min-h` and `max-h`. */
export const Textarea = ({
  className,
  bare,
  ...rest
}: Omit<ComponentProps<typeof UiTextarea>, "className"> & { className?: string; bare?: boolean }) => (
  <UiTextarea
    {...rest}
    className={
      bare
        ? cx("block w-full resize-none bg-transparent leading-relaxed outline-none", className)
        : cx(FIELD, "block py-2 leading-relaxed", rest.autoResize ? "resize-none" : "resize-y", className)
    }
  />
);

/**
 * A control with its name above it. `error` is what is wrong with what was typed, said under the control and read out
 * with it: pass a form's own check, or `act.problem("price")` for what the server said about that field. Without one,
 * the browser's own message shows once a form is sent with the field unfinished.
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
}) {
  return (
    <UiField className="block" invalid={error ? true : undefined}>
      <FieldLabel className="mb-1.5 block w-fit text-sm font-medium text-ink-2">{label}</FieldLabel>
      {children}
      {hint && <FieldDescription className="mt-1.5 text-xs leading-relaxed text-muted">{hint}</FieldDescription>}
      <FieldError className="mt-1.5 text-xs leading-relaxed text-red-fg">{error || undefined}</FieldError>
    </UiField>
  );
}

const asNumber = (text: string | undefined) => {
  const value = text === undefined || text.trim() === "" ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : null;
};
const asText = (value: number | null) => (value === null ? "" : String(value));

/**
 * A number typed into a box: dollars unless `unit` says otherwise. It is shown as money ($1,250.50), reads what is
 * typed in the same shape, keeps to `min` and `max`, and steps with the arrow keys. The value is plain text such as
 * "1250.5" (empty when nothing is typed), so a form turns it into cents as it always has.
 *
 * `onChange` runs as a number is typed; `onCommit` once, when typing is finished and the number has changed, which is
 * the one to save from.
 */
export function Amount({
  value,
  defaultValue,
  onChange,
  onCommit,
  unit = "dollars",
  whole,
  min = 0,
  max,
  placeholder,
  required,
  disabled,
  className,
}: {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onCommit?: (value: string) => void;
  unit?: "dollars" | "percent" | "count";
  whole?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const digits = whole || unit === "count" ? 0 : 2;
  return (
    <NumberInput
      {...(value === undefined ? { defaultValue: asNumber(defaultValue) } : { value: asNumber(value) })}
      onValueChange={(next) => onChange?.(asText(next))}
      onValueCommit={(next) => onCommit?.(asText(next))}
      min={min}
      max={max}
      step={digits ? 0.01 : 1}
      largeStep={unit === "dollars" ? 100 : 10}
      locale="en-US"
      format={
        unit === "dollars"
          ? {
              style: "currency",
              currency: "USD",
              minimumFractionDigits: digits,
              maximumFractionDigits: digits,
              trailingZeroDisplay: "stripIfInteger",
            }
          : { maximumFractionDigits: digits }
      }
      required={required}
      disabled={disabled}
    >
      <NumberInputGroup className={cx(BOX, className)}>
        <NumberInputControl
          placeholder={placeholder ?? (unit === "dollars" ? "$" : undefined)}
          className={cx(INSIDE, "tabular-nums")}
        />
        {unit === "percent" && <span className="pr-2.5 text-sm text-muted">%</span>}
      </NumberInputGroup>
    </NumberInput>
  );
}

/** A key or a secret: hidden as it is typed, with a button to look at it. */
export function Secret({
  value,
  onChange,
  placeholder,
  required,
  disabled,
  autoComplete = "off",
  className,
}: {
  value: string;
  onChange: (event: { target: { value: string } }) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  spellCheck?: boolean;
  className?: string;
}) {
  return (
    <PasswordInput
      value={value}
      onValueChange={(next) => onChange({ target: { value: next } })}
      autoComplete={autoComplete}
      required={required}
      disabled={disabled}
      className={cx(BOX, className)}
    >
      <PasswordInputControl placeholder={placeholder} spellCheck={false} className={cx(INSIDE, "font-mono text-sm")} />
      <PasswordInputToggle
        aria-label="Show what is typed"
        className="mr-1 grid size-6.5 shrink-0 place-items-center rounded-md text-muted outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/40 [&_svg]:size-4"
      >
        {(state) => (state.visible ? <EyeOff /> : <Eye />)}
      </PasswordInputToggle>
    </PasswordInput>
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

/** One choice from a short list where each choice needs a sentence: every one is a card that can be pressed. */
export function Choices<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  /** Leave out inside a `Field`, whose name it takes. */
  label?: string;
  value: T;
  options: readonly { readonly value: T; readonly label: ReactNode }[];
  onPick: (value: T) => void;
}) {
  return (
    <RadioGroup
      {...(label ? { "aria-label": label } : {})}
      value={value}
      onValueChange={(next) => next && onPick(next as T)}
      className="space-y-2"
    >
      {options.map((o) => (
        <label
          key={o.value}
          className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line-2 p-3 text-sm has-[[data-checked]]:border-accent has-[[data-checked]]:bg-accent/5"
        >
          <Radio
            value={o.value}
            className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-muted/55 bg-raised p-0 data-[checked]:border-accent data-[checked]:bg-accent"
          >
            <RadioIndicator className="block size-1.5 rounded-full bg-on-accent" />
          </Radio>
          <span className="min-w-0">{o.label}</span>
        </label>
      ))}
    </RadioGroup>
  );
}
/** One choice from a few that are drawn by hand: a `ChoiceGroup` of `Choice`s, each a button with `data-checked`. */
export { Radio as Choice, RadioGroup as ChoiceGroup };

/**
 * Tabs across the top of a page, with a `TabPanel` under them for each. The selected one is the caller's to keep, so
 * it can live in the address.
 */
export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onPick,
  children,
}: {
  label: string;
  value: T;
  tabs: readonly { readonly value: T; readonly label: ReactNode }[];
  onPick: (value: T) => void;
  /** What sits under the row: the panels, and anything shown above them on every tab. */
  children: ReactNode;
}) {
  return (
    <UiTabs value={value} onValueChange={(next) => next && next !== value && onPick(next as T)}>
      <TabsList aria-label={label} className="flex gap-1 scrollbar-none overflow-x-auto border-b border-line-2">
        {tabs.map((tab) => (
          <TabsTab
            key={tab.value}
            value={tab.value}
            className="-mb-px h-11 shrink-0 border-b-2 border-transparent px-3 text-sm font-medium whitespace-nowrap text-muted hover:text-ink data-[selected]:border-ink data-[selected]:text-ink"
          >
            {tab.label}
          </TabsTab>
        ))}
      </TabsList>
      {children}
    </UiTabs>
  );
}
export const TabPanel = ({ value, className, children }: { value: string; className?: string; children: ReactNode }) => (
  <TabsPanel value={value} className={cx(className)}>
    {children}
  </TabsPanel>
);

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
        <UiButton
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
        </UiButton>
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

const MB = 1024 * 1024;
/** Why a chosen file was left out, in words. */
function refused(rejected: readonly { file: File; reasons: readonly string[] }[], maxMb?: number) {
  const first = rejected[0];
  if (!first) return;
  const why = first.reasons.includes("file-too-large")
    ? `is larger than ${maxMb} MB`
    : first.reasons.includes("file-type")
      ? "is not a kind of file that can go here"
      : first.reasons.includes("too-many-files")
        ? "is one file too many"
        : "could not be added";
  toast(`${first.file.name} ${why}.`, true);
}

/**
 * One file, chosen with a button. `value` given: the file is held and named beside the button until the form is sent,
 * with a way to take it off. `value` left out: the file is handed to `onPick` at once and nothing is held, for a
 * button that sends a file as soon as it is chosen. `quiet` draws it as a small text button in a row.
 */
export function FilePick({
  label,
  accept,
  maxMb,
  value,
  onPick,
  quiet,
  busy,
}: {
  label: string;
  accept?: string;
  maxMb?: number;
  value?: File | null;
  onPick: (file: File | null) => void;
  quiet?: boolean;
  busy?: boolean;
}) {
  const held = value !== undefined;
  return (
    <FileInput
      accept={accept}
      maxSize={maxMb ? maxMb * MB : undefined}
      value={value ? [value] : []}
      onValueChange={(files) => onPick(files.at(-1) ?? null)}
      onReject={(rejected) => refused(rejected, maxMb)}
      disabled={busy}
    >
      <span className={cx("flex min-w-0 items-center gap-2.5", !quiet && "min-h-8.5")}>
        <FileInputTrigger
          className={cx(
            "shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-accent/40 data-[disabled]:opacity-60",
            quiet
              ? "rounded-md px-1.5 py-1 text-xs text-amber-fg hover:bg-hover"
              : "h-8.5 rounded-lg border border-line-2 bg-raised px-3 text-sm font-medium shadow-btn hover:bg-hover",
          )}
        >
          {label}
        </FileInputTrigger>
        {held && !quiet && (
          <span className={cx("min-w-0 truncate text-sm", value ? "text-ink-2" : "text-muted")}>
            {value ? value.name : "No file chosen"}
          </span>
        )}
        {held && value && (
          <Button
            look="ghost"
            className="-ml-1 h-7 px-1.5"
            aria-label={`Take off ${value.name}`}
            icon={<X />}
            onClick={() => onPick(null)}
          />
        )}
      </span>
    </FileInput>
  );
}

/**
 * A place to drop files, with a button for choosing them. Every accepted file is handed to `onFiles` at once and
 * nothing is held: what happens to them (sending, a count as they arrive) is shown by `children`.
 */
export function FileDrop({
  accept,
  many,
  busy,
  onFiles,
  className,
  children,
}: {
  accept?: string;
  many?: boolean;
  busy?: boolean;
  onFiles: (files: File[]) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <FileInput
      accept={accept}
      multiple={many}
      value={[]}
      onValueChange={(files) => files.length > 0 && onFiles(files)}
      onReject={(rejected) => refused(rejected)}
      disabled={busy}
    >
      <FileInputDropzone
        className={cx(
          "relative rounded-xl border border-dashed border-line-2 transition-colors hover:bg-hover data-[dragging]:border-accent data-[dragging]:bg-accent/5 data-[drag-reject]:border-red-fg",
          className,
        )}
      >
        {children}
      </FileInputDropzone>
    </FileInput>
  );
}
export { FileInputTrigger as FileDropButton };

/** A day kept as 2027-01-14, picked from the same calendar as every other date. */
export function DayPick({
  label,
  value,
  onPick,
  past,
}: {
  label: string;
  value: string | null;
  onPick: (day: string | null) => void;
  /** A day that has already happened, such as a payment or a signature. */
  past?: boolean;
}) {
  return (
    <DatePick
      plain
      past={past}
      label={label}
      value={fromDateInput(value ?? "")}
      onPick={(next) => onPick(next ? dateInput(next) : null)}
    />
  );
}

/** A time of day, typed a part at a time. The value is 24-hour text such as "14:30", or null while unfinished. */
export function TimePick({
  label,
  value,
  onPick,
}: {
  label: string;
  value: string | null;
  onPick: (time: string | null) => void;
}) {
  return (
    <TimeInput
      aria-label={label}
      value={value}
      onValueChange={onPick}
      locale="en-US"
      className={cx(
        BOX,
        "w-fit gap-px px-2.5 tabular-nums",
        "[&_[data-slot=time-input-segment]]:rounded [&_[data-slot=time-input-segment]]:px-0.5 [&_[data-slot=time-input-segment]]:outline-none",
        "[&_[data-slot=time-input-segment]:focus]:bg-accent/15 [&_[data-slot=time-input-segment][data-empty]]:text-muted",
      )}
    />
  );
}

/**
 * A thin bar filled as far as `value` reaches toward `of`. A reading that stands still, such as a score, is a meter;
 * with `task` it is how far a piece of work has come. `label` names it for a screen reader, which hears "9 of 10".
 */
export function Bar({
  value,
  of,
  label,
  task,
  dim,
  className,
}: {
  value: number;
  of: number;
  label: string;
  task?: boolean;
  /** Drawn grey, for a reading that is only a guess. */
  dim?: boolean;
  className?: string;
}) {
  const [Root, Track, Fill] = task ? [Progress, ProgressTrack, ProgressIndicator] : [Meter, MeterTrack, MeterIndicator];
  const words = `${value.toLocaleString("en-US")} of ${of.toLocaleString("en-US")}`;
  return (
    <Root aria-label={label} value={of ? value : 0} max={of || 1} getValueLabel={() => words} className={className}>
      <Track className="block h-1 overflow-hidden rounded-full bg-gray-bg">
        <Fill
          className={cx("block h-full rounded-full transition-[width] duration-500", dim ? "bg-muted/50" : "bg-accent")}
        />
      </Track>
    </Root>
  );
}

const PAGE =
  "grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-sm tabular-nums text-ink-2 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/40 data-[current]:bg-hover data-[current]:font-medium data-[current]:text-ink data-[disabled]:pointer-events-none data-[disabled]:opacity-40 [&_svg]:size-4";

/** The pages of a long list: each page by number, with the gaps closed up, and a step either way. `page` counts from 1. */
export function Pager({
  page,
  pages,
  onPage,
  label,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  label: string;
}) {
  return (
    <Pagination aria-label={label} page={page} pageCount={pages} onPageChange={onPage}>
      <PaginationList className="flex items-center gap-0.5">
        {({ items }) => (
          <>
            <PaginationItem>
              <PaginationPrevious aria-label="Previous page" className={PAGE}>
                <ChevronLeft />
              </PaginationPrevious>
            </PaginationItem>
            {items.map((item) => (
              <PaginationItem key={item} className="max-sm:hidden">
                {typeof item === "number" ? (
                  <PaginationLink page={item} className={PAGE} />
                ) : (
                  <PaginationEllipsis className="px-1 text-muted" />
                )}
              </PaginationItem>
            ))}
            <li className="px-1.5 text-sm text-muted sm:hidden" aria-hidden>
              {page} of {pages}
            </li>
            <PaginationItem>
              <PaginationNext aria-label="Next page" className={PAGE}>
                <ChevronRight />
              </PaginationNext>
            </PaginationItem>
          </>
        )}
      </PaginationList>
    </Pagination>
  );
}

/** Whether the screen answers a media query now, such as "(min-width: 64rem)". False while the server writes the page. */
export function useScreen(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

/**
 * A panel that slides over the page from one side, for a small screen: the page behind is dimmed and out of reach,
 * focus stays inside, and Escape, a press outside or a drag back to the edge closes it. `label` names it for a screen
 * reader; the panel draws its own heading.
 */
export function SidePanel({
  open,
  onClose,
  side,
  label,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  side: "left" | "right";
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Drawer open={open} side={side} onOpenChange={(next) => !next && onClose()}>
      <DrawerBackdrop className="fixed inset-0 z-40 bg-black/40" />
      <DrawerContent
        initialFocus="content"
        className={cx("z-50 flex h-full max-w-full flex-col shadow-float outline-none", className)}
      >
        <DrawerTitle className="sr-only">{label}</DrawerTitle>
        {children}
      </DrawerContent>
    </Drawer>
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
