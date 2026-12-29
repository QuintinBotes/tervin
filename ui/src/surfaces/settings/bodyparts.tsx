/**
 * The small pieces the Agents, Keyboard and Terminal bodies share, drawn on the stock
 * components: a framed list, a labelled input, a state mark that says its state in words,
 * and the grouped picker.
 *
 * Their own file because three section files need the same four things and Tailwind reads
 * each file it is told to, so a class written twice is a class two files have to keep equal.
 */

import type { KeyboardEvent, ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FOUND_LABEL, FOUND_ROW } from "@/design/tervin/Settings";
import { cn } from "@/lib/utils";

/** A framed list whose rows are separated by one hairline. */
export const LIST = "flex flex-col divide-y overflow-hidden rounded-lg border bg-card";

/** One row in such a list. */
export const ITEM = "flex min-w-0 items-center gap-2 px-3 py-2";

/** A sentence under a control. */
export const NOTE = "text-xs text-muted-foreground";

/** Text set in the terminal's face and clipped to its column. */
export const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";

/** A text area drawn like the stock Input. */
export const TEXTAREA =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 font-mono text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** A name above an input, associated with it. */
export function LabelledInput({
  label,
  value,
  onChange,
  testId,
  placeholder,
  mono,
  className,
  onKeyDown,
  type,
  min,
  max,
}: {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  testId?: string;
  placeholder?: string;
  mono?: boolean;
  className?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  type?: string;
  min?: number;
  max?: number;
}) {
  return (
    <label {...FOUND_ROW} className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span {...FOUND_LABEL} className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input
        type={type ?? "text"}
        min={min}
        max={max}
        value={value}
        placeholder={placeholder}
        data-testid={testId}
        spellCheck={false}
        className={cn(mono && "font-mono")}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
    </label>
  );
}

/**
 * Whether something is so, as a glyph that carries its own words.
 *
 * A tick for yes and a dash for no, with the sentence in the accessible name, so the
 * answer is never the colour alone.
 */
export function Mark({
  on,
  yes,
  no,
  title,
}: {
  on: boolean;
  yes: string;
  no: string;
  title?: string;
}) {
  return (
    <span
      role="img"
      aria-label={on ? yes : no}
      title={title}
      className={cn("inline-flex size-4 flex-none items-center justify-center", on ? "text-success" : "text-muted-foreground")}
    >
      {on ? <Check aria-hidden className="size-3.5" /> : <Minus aria-hidden className="size-3.5" />}
    </span>
  );
}

export interface PickRow {
  id: string;
  label: string;
  /** Muted words after the label: what the choice was drawn for. */
  note?: string;
}

export interface PickGroup {
  label: string;
  rows: PickRow[];
}

/** The stock Select over groups of rows, with the chosen row's name in the closed field. */
export function GroupedSelect({
  value,
  onChange,
  groups,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (id: string) => void;
  groups: PickGroup[];
  placeholder: string;
  /** The accessible name of the closed field. */
  label: string;
  className?: string;
}) {
  const items: Record<string, string> = {};
  for (const group of groups) for (const row of group.rows) items[row.id] = row.label;
  return (
    <Select
      value={value}
      items={items}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className={cn("min-w-44", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="min-w-64">
        {groups.map((group) => (
          <SelectGroup key={group.label}>
            <SelectLabel>{group.label}</SelectLabel>
            {group.rows.map((row) => (
              <SelectItem key={row.id} value={row.id}>
                {row.label}
                {row.note && <span className="text-xs text-muted-foreground">{row.note}</span>}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
