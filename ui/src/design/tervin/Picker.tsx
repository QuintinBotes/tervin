/**
 * A list of offers where a row that cannot be chosen says why on its own face.
 *
 * Not the stock `Select`, for two reasons the stock one cannot carry: a refusal belongs to
 * the row ("codex not found on PATH" is true of one runtime and false of the four around
 * it), and a model list long enough to need a filter box. So an unavailable row is still
 * drawn, `aria-disabled` rather than `disabled` so the arrows still reach it and its reason
 * is announced, and is refused here rather than by the browser. Each row's name is its
 * label and its description is whatever is at its right, the note or the refusal.
 *
 * Drawn in the stock Select's own classes, trigger and popup, so it reads as one control.
 */

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/strings";

export interface PickerRow {
  id: string;
  label: string;
  /** A glyph drawn before the label, never in its place: the label stays the row's name. */
  icon?: ReactNode;
  /** Drawn muted at the right of the row: the runtime, or a gate's summary. */
  note?: string;
  /** Why this row cannot be chosen. Present means unavailable; the text is the reason. */
  unavailable?: string;
}

export interface PickerGroup {
  label: string;
  rows: PickerRow[];
}

export interface PickerProps {
  /** The question this picker answers, and the trigger's accessible name. */
  label: string;
  groups: PickerGroup[];
  value: string | null;
  onChange: (id: string) => void;
  placeholder: string;
  /** A filter box at the head of the open list, for a list long enough to need one. */
  searchable?: true;
}

export function Picker({ label, groups, value, onChange, placeholder, searchable }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const filter = useRef<HTMLInputElement>(null);

  const chosen = groups.flatMap((group) => group.rows).find((row) => row.id === value) ?? null;
  // Matched on the label alone: the note is about how a row runs, not what it is.
  const needle = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => row.label.toLowerCase().includes(needle)),
    }))
    .filter((group) => group.rows.length > 0);

  const options = (): HTMLElement[] =>
    [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];

  const close = () => {
    setOpen(false);
    field.current?.focus();
  };

  // The list exists only from the render after the one that opened it.
  useEffect(() => {
    if (!open) return;
    const rendered = options();
    const at = rendered.findIndex((row) => row.getAttribute("aria-selected") === "true");
    rendered[at < 0 ? 0 : at]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // `pointerdown`, so a press outside closes the list before whatever it landed on acts.
    const away = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const moveTo = (at: number) => {
    const rendered = options();
    if (rendered.length === 0) return;
    rendered[Math.min(rendered.length - 1, Math.max(0, at))]?.focus();
  };

  const choose = (row: PickerRow) => {
    if (row.unavailable !== undefined) return;
    onChange(row.id);
    close();
  };

  return (
    <div
      ref={root}
      className="relative min-w-0"
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          // An Escape meant for this list must not also close the dialog it sits in.
          event.stopPropagation();
          event.preventDefault();
          close();
          return;
        }
        // Home and End belong to the caret while the filter box has the keyboard.
        const inFilter = event.target === filter.current;
        const rendered = options();
        const at = rendered.indexOf(document.activeElement as HTMLElement);
        if (event.key === "ArrowDown") moveTo(at + 1);
        else if (event.key === "ArrowUp") moveTo(at - 1);
        else if (event.key === "Home" && !inFilter) moveTo(0);
        else if (event.key === "End" && !inFilter) moveTo(rendered.length - 1);
        else return;
        event.preventDefault();
      }}
    >
      <button
        ref={field}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-slot="select-trigger"
        className={cn(
          "flex h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-left text-sm whitespace-nowrap outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50",
          !chosen && "text-muted-foreground",
        )}
        onClick={() => setOpen((was) => !was)}
      >
        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis">
          {chosen ? chosen.label : placeholder}
        </span>
        <ChevronDownIcon aria-hidden className="pointer-events-none size-4 text-muted-foreground" />
      </button>
      {open ? (
        <div
          ref={list}
          id={listId}
          role="listbox"
          data-slot="select-content"
          className="absolute top-full right-0 left-0 z-50 mt-1 flex max-h-72 flex-col overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
        >
          {searchable ? (
            <input
              ref={filter}
              aria-label={t("picker.filterModels")}
              className="mb-1 h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          {shown.map((group) => (
            <div key={group.label}>
              <div className="px-1.5 py-1 text-xs text-muted-foreground">{group.label}</div>
              {group.rows.map((row) => {
                const describedBy =
                  row.unavailable !== undefined || row.note ? `${listId}-${row.id}` : undefined;
                return (
                  <button
                    key={row.id}
                    type="button"
                    role="option"
                    aria-selected={row.id === value}
                    aria-disabled={row.unavailable !== undefined ? true : undefined}
                    aria-label={row.label}
                    aria-describedby={describedBy}
                    tabIndex={-1}
                    data-slot="select-item"
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none focus:bg-accent focus:text-accent-foreground aria-disabled:cursor-not-allowed aria-selected:font-medium"
                    onClick={() => choose(row)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      choose(row);
                    }}
                  >
                    {row.icon}
                    <span
                      className={cn(
                        "min-w-0 flex-none",
                        row.unavailable !== undefined && "text-muted-foreground",
                      )}
                    >
                      {row.label}
                    </span>
                    {row.unavailable !== undefined ? (
                      <span id={describedBy} className="ml-auto min-w-0 text-right text-xs">
                        {row.unavailable}
                      </span>
                    ) : row.note ? (
                      <span
                        id={describedBy}
                        className="ml-auto min-w-0 text-right text-xs text-muted-foreground"
                      >
                        {row.note}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
