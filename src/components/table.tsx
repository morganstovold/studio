import { ArrowDown, ArrowUp, ListFilter, Search, X } from "lucide-react";
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input";
import { type ReactNode, useMemo, useState } from "react";

import { Button, Checkbox, cx, Menu, MenuItem } from "./ui.tsx";

export interface Column<Row> {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly width: number;
  readonly cell: (row: Row) => ReactNode;
  /** What to sort by. Leave it out for a column that cannot be sorted. */
  readonly sort?: (row: Row) => string | number | null;
  readonly right?: boolean;
}
export interface Filter<Row> {
  readonly label: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly of: (row: Row) => string | null;
}

/** A dense grid with a name column that stays put, sorting, filters and selection. */
export function Table<Row extends { id: string }>(props: {
  rows: readonly Row[];
  columns: readonly Column<Row>[];
  noun: string;
  search?: (row: Row) => string;
  filters?: readonly Filter<Row>[];
  start?: { key: string; down: boolean };
  selected?: ReadonlySet<string>;
  onSelect?: (ids: ReadonlySet<string>) => void;
  onOpen?: (row: Row) => void;
  empty: ReactNode;
  /** Buttons for the selected rows. They float above the table while something is selected. */
  actions?: ReactNode;
}) {
  const { rows, columns, filters = [], selected, onSelect } = props;
  const [order, setOrder] = useState(props.start);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const shown = useMemo(() => {
    const words = text.trim().toLowerCase();
    let list = rows.filter(
      (row) =>
        (!words || props.search?.(row).toLowerCase().includes(words)) &&
        filters.every((f) => !chosen[f.label] || f.of(row) === chosen[f.label]),
    );
    const by = columns.find((c) => c.key === order?.key)?.sort;
    if (by && order) {
      list = list.toSorted((a, b) => {
        const x = by(a);
        const y = by(b);
        if (x === y) return 0;
        // Blanks go last whichever way the column runs.
        if (x === null || x === "") return 1;
        if (y === null || y === "") return -1;
        const way = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
        return order.down ? -way : way;
      });
    }
    return list;
  }, [rows, columns, filters, text, chosen, order, props.search]);

  const all = shown.length > 0 && shown.every((r) => selected?.has(r.id));
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Toolbar>
        {props.search && <SearchBox label={`Search ${props.noun}`} value={text} onChange={setText} />}
        {filters.map((f) => (
          <Menu
            key={f.label}
            align="start"
            trigger={
              <FilterButton on={!!chosen[f.label]}>
                {chosen[f.label] ? `${f.label}: ${f.options.find((o) => o.value === chosen[f.label])?.label}` : f.label}
              </FilterButton>
            }
          >
            <MenuItem
              onSelect={() =>
                setChosen((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== f.label)))
              }
              checked={!chosen[f.label]}
            >
              Any
            </MenuItem>
            {f.options.map((o) => (
              <MenuItem
                key={o.value}
                onSelect={() => setChosen((c) => ({ ...c, [f.label]: o.value }))}
                checked={chosen[f.label] === o.value}
              >
                {o.label}
              </MenuItem>
            ))}
          </Menu>
        ))}
        <span className="ml-auto text-xs text-muted tabular-nums">
          {shown.length === rows.length
            ? `${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? one(props.noun) : props.noun}`
            : `${shown.length.toLocaleString("en-US")} of ${rows.length.toLocaleString("en-US")}`}
        </span>
      </Toolbar>
      {shown.length === 0 ? (
        rows.length === 0 ? (
          props.empty
        ) : (
          <p className="py-16 text-center text-sm text-muted">Nothing matches.</p>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                {columns.map((c, at) => (
                  <th
                    key={c.key}
                    style={{ width: c.width, minWidth: c.width }}
                    aria-sort={order?.key === c.key ? (order.down ? "descending" : "ascending") : undefined}
                    className={cx(
                      "sticky top-0 z-10 h-10 border-b border-line bg-sunken px-3 text-left text-xs font-medium text-muted",
                      at === 0 && "left-0 z-20 border-r pl-5",
                      c.right && "text-right",
                    )}
                  >
                    <span className={cx("flex items-center gap-2.5", c.right && "justify-end")}>
                      {at === 0 && onSelect && (
                        <Checkbox
                          label="Select all"
                          on={all}
                          some={!!selected?.size}
                          onChange={(on) => onSelect(new Set(on ? shown.map((r) => r.id) : []))}
                        />
                      )}
                      <button
                        type="button"
                        disabled={!c.sort}
                        onClick={() =>
                          setOrder((o) =>
                            o?.key !== c.key
                              ? { key: c.key, down: false }
                              : o.down
                                ? undefined
                                : { key: c.key, down: true },
                          )
                        }
                        className={cx(
                          "flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0",
                          c.sort && "hover:text-ink",
                        )}
                      >
                        {c.icon}
                        <span className="truncate">{c.label}</span>
                        {order?.key === c.key &&
                          (order.down ? <ArrowDown className="text-accent" /> : <ArrowUp className="text-accent" />)}
                      </button>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                // Keyboard users open the row through the link in its first cell.
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
                <tr
                  key={row.id}
                  // Links, menus and checkboxes in a row do their own thing.
                  onClick={(e) => !(e.target as Element).closest("a, button, input") && props.onOpen?.(row)}
                  className="group"
                >
                  {columns.map((c, at) => (
                    <td
                      key={c.key}
                      style={{ maxWidth: c.width }}
                      className={cx(
                        "h-12 border-b border-line px-3 transition-colors duration-100",
                        selected?.has(row.id) ? "bg-accent-soft" : "bg-surface group-hover:bg-sunken",
                        at === 0 && "sticky left-0 z-[5] border-r pl-5 font-medium",
                        c.right && "text-right tabular-nums",
                      )}
                    >
                      {at === 0 && onSelect ? (
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Checkbox
                            label="Select"
                            on={selected?.has(row.id) ?? false}
                            onChange={(on) => {
                              const next = new Set(selected);
                              if (on) next.add(row.id);
                              else next.delete(row.id);
                              onSelect(next);
                            }}
                          />
                          <span className="min-w-0 flex-1">{c.cell(row)}</span>
                        </span>
                      ) : (
                        <div className="truncate">{c.cell(row)}</div>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {props.actions && onSelect && !!selected?.size && (
        <SelectionBar count={selected.size} onClear={() => onSelect(new Set())}>
          {props.actions}
        </SelectionBar>
      )}
    </div>
  );
}

export const None = () => <span className="text-muted/60">—</span>;

const one = (noun: string) =>
  noun
    .replace(/ies$/, "y")
    .replace(/people$/, "person")
    .replace(/s$/, "");

/** The row of search and filters under the top bar. */
export const Toolbar = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-13 shrink-0 items-center gap-2 border-b border-line px-5 py-2 max-sm:scrollbar-none max-sm:overflow-x-auto max-sm:*:shrink-0 sm:flex-wrap">
    {children}
  </div>
);

export const SearchBox = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) => (
  <div className="relative w-64 max-w-full max-sm:w-40">
    <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted" />
    <InputGroup className="group flex h-8 items-center rounded-lg bg-sunken pr-1 pl-8.5 transition-shadow focus-within:bg-raised focus-within:shadow-[inset_0_0_0_1px_var(--color-line-2)]">
      <Input
        value={value}
        onValueChange={onChange}
        placeholder={label}
        aria-label={label}
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
      />
      <InputClear
        aria-label="Clear the search"
        className="grid size-6 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
      >
        <X className="size-3.5" />
      </InputClear>
    </InputGroup>
  </div>
);

export const FilterButton = ({
  on,
  children,
  ...rest
}: { on: boolean; children: ReactNode } & Omit<Parameters<typeof Button>[0], "children">) => (
  <Button
    {...rest}
    look="ghost"
    icon={<ListFilter />}
    className={cx("h-8 px-2.5!", on && "bg-accent-soft! text-accent!")}
  >
    {children}
  </Button>
);

export const SelectionBar = ({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) => (
  <div
    role="toolbar"
    aria-label="Selected rows"
    className="absolute inset-x-0 bottom-5 z-30 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-xl bg-raised p-1.5 text-sm shadow-float"
  >
    <span className="pl-2 font-medium whitespace-nowrap tabular-nums">{count} selected</span>
    <span className="mx-1 h-5 w-px bg-line-2" />
    {children}
    <Button look="ghost" aria-label="Clear selection" icon={<X />} onClick={onClear} />
  </div>
);
