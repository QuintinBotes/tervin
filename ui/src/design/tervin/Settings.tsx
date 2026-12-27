/**
 * Settings as one scrolling page (`design/screens/Settings.html`): a 720px column of
 * sections, each a 15px heading in 600 with 28px above it and a line under it, then rows
 * with a top border, 12px of padding, a 500 label and a 12px description, and the control
 * at the right.
 *
 * Presentational. What each row reads and writes is `surfaces/settings`'s; this file is
 * here because Tailwind reads `design/tervin` and not that folder, whose old class names
 * would emit utilities over the old sheets.
 */

import { useState, type ReactNode } from "react";
import { ChevronRight, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { PageHeader } from "./PageHeader";
import { StateGlyph, type GlyphState } from "./StateGlyph";

/**
 * What makes a piece of the page findable by the search in its header: the row, its label and
 * its explanation, marked on the elements that draw them. There is no list of rows anywhere, so
 * a row built from these pieces is found and one that is not built from them fails
 * `every_control_on_the_page_is_in_a_row_the_search_finds`.
 */
export const FOUND_ROW = { "data-settings-row": "" } as const;
export const FOUND_LABEL = { "data-settings-label": "" } as const;
export const FOUND_LINE = { "data-settings-line": "" } as const;

export function SettingsPage({
  search,
  results,
  children,
}: {
  /** The search field, at the header's right. */
  search?: ReactNode;
  /** What the search found. While it is drawn the page stays mounted under it, hidden. */
  results?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={t("settings.field.settings")}
      data-testid="settings-surface"
      className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background font-sans text-sm text-foreground"
    >
      <PageHeader title={t("settings.field.settings")}>{search}</PageHeader>
      <div className="min-h-0 flex-1 overflow-auto px-5 pb-10">
        {results && <div className="mx-auto flex w-full max-w-[720px] flex-col pt-4">{results}</div>}
        <div data-settings-page hidden={!!results} className="mx-auto w-full max-w-[720px] flex-col [&:not([hidden])]:flex">
          {children}
        </div>
      </div>
    </section>
  );
}

export function SettingsSection({
  id,
  title,
  line,
  children,
}: {
  id: string;
  title: string;
  line?: string;
  children: ReactNode;
}) {
  const heading = `settings-section-${id}-title`;
  return (
    <section
      aria-labelledby={heading}
      data-testid={`settings-section-${id}`}
      className="flex flex-col pt-7"
    >
      <h2 id={heading} className="m-0 text-[15px] font-semibold">
        {title}
      </h2>
      {line && <p className="m-0 mt-1.5 mb-3 text-xs text-muted-foreground">{line}</p>}
      <div className={cn("flex flex-col", !line && "mt-3")}>{children}</div>
    </section>
  );
}

/** One row: the label and its description at the left, the control at the right. */
export function SettingsRow({
  label,
  description,
  children,
  testId,
  mono,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  testId?: string;
  /** The description is a path or a pattern, drawn in the terminal's face. */
  mono?: boolean;
}) {
  return (
    <div
      {...FOUND_ROW}
      data-testid={testId}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t py-3"
    >
      <div className="flex min-w-0 flex-[1_1_15rem] flex-col gap-0.5">
        <span {...FOUND_LABEL} className="font-medium">{label}</span>
        {description && (
          <span {...FOUND_LINE} className={cn("text-xs text-muted-foreground", mono && "font-mono break-all")}>
            {description}
          </span>
        )}
      </div>
      {children && <div className="flex flex-none items-center gap-3">{children}</div>}
    </div>
  );
}

/** A switch with its state said in a word beside it, so the state is never colour alone. */
export function OnOff({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  testId?: string;
}) {
  return (
    <span className="inline-flex items-center gap-3">
      <span className="text-xs text-muted-foreground" aria-hidden>
        {checked ? t("settings.on") : t("settings.off")}
      </span>
      <Switch
        checked={checked}
        onCheckedChange={(next) => onChange(next)}
        aria-label={label}
        data-testid={testId}
      />
    </span>
  );
}

/** A segmented choice of one: the design's System, Dark, Light. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  testId,
}: {
  value: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  onChange: (next: T) => void;
  label: string;
  testId?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      data-testid={testId}
      value={[value]}
      onValueChange={(next) => {
        // A press on the chosen one would empty the group; a choice of one stays chosen.
        const picked = next[0] as T | undefined;
        if (picked !== undefined && picked !== value) onChange(picked);
      }}
      spacing={0}
      className="rounded-lg border bg-muted p-0.5"
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.id}
          value={o.id}
          size="sm"
          data-testid={testId ? `${testId}-${o.id}` : undefined}
          className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground"
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** A sentence on the page that is not a row: a note, a refusal, a read that failed. */
export function SettingsNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="m-0 border-t py-3 text-xs text-muted-foreground">
      {children}
    </p>
  );
}

export interface DrawnRule {
  id: string;
  pattern: string;
  /** What it matches beyond the pattern, or null where the pattern is the whole of it. */
  also: string | null;
  effect: string;
  name: string;
  enabled: boolean;
  /** Whose it is, in a word: built in, or yours. */
  whose: string;
  /** Present only on a rule the person added, which is the only kind they can remove. */
  onRemove?: () => void;
  /** Present only on a built-in rule that asks, which is the only kind they can switch. */
  onSwitch?: (on: boolean) => void;
}

/** The rules the engine holds: the pattern in mono, the effect as a word, and whose it is. */
export function RulesTable({ rules }: { rules: DrawnRule[] }) {
  return (
    <ul
      data-testid="settings-rules"
      className="m-0 mb-3 flex list-none flex-col overflow-hidden rounded-lg border bg-card p-0"
    >
      {rules.map((rule) => (
        <li
          key={rule.id}
          data-testid={`settings-rule-${rule.id}`}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-3 py-2.5 first:border-t-0"
        >
          <span className="flex min-w-0 flex-col">
            {rule.pattern && <code className="font-mono text-[13px] break-all">{rule.pattern}</code>}
            {rule.also && <span className="text-xs">{rule.also}</span>}
            {rule.name && <span className="text-xs text-muted-foreground">{rule.name}</span>}
          </span>
          <span className="inline-flex items-center gap-3 text-xs">
            <span className="font-medium">
              {rule.effect}
              {!rule.enabled && (
                <span className="text-muted-foreground"> · {t("settings.rules.disabled")}</span>
              )}
            </span>
            <span className="text-muted-foreground" data-testid={`settings-rule-${rule.id}-whose`}>
              {rule.whose}
            </span>
            {rule.onSwitch && (
              <Switch
                checked={rule.enabled}
                onCheckedChange={rule.onSwitch}
                aria-label={t("settings.rules.switch", { name: rule.name || rule.pattern })}
                data-testid={`settings-rule-${rule.id}-switch`}
              />
            )}
            {rule.onRemove && (
              <Button
                variant="outline"
                size="sm"
                data-testid={`settings-rule-${rule.id}-remove`}
                onClick={rule.onRemove}
              >
                {t("settings.rules.remove")}
              </Button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The plain warning before Tervin stops asking about something. The safe answer is the
 * primary one and comes first, as it does on the approval.
 */
export function StopAskingDialog({
  names,
  onKeep,
  onStop,
}: {
  /** What would no longer be asked about, or null when nothing is being switched off. */
  names: string | null;
  onKeep: () => void;
  onStop: () => void;
}) {
  return (
    <Dialog open={names !== null} onOpenChange={(open) => !open && onKeep()}>
      <DialogContent aria-modal="true" showCloseButton={false} data-testid="settings-rules-off">
        <DialogHeader>
          <DialogTitle>{t("settings.rules.off.title")}</DialogTitle>
          <DialogDescription>{t("settings.rules.off.warning", { names: names ?? "" })}</DialogDescription>
        </DialogHeader>
        <p className="m-0 text-xs text-muted-foreground">{t("settings.rules.off.rest")}</p>
        <DialogFooter>
          <Button onClick={onKeep}>{t("settings.rules.off.keep")}</Button>
          <Button variant="destructive" data-testid="settings-rules-off-confirm" onClick={onStop}>
            {t("settings.rules.off.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One labelled text field of the rule form. */
function RuleField({
  label,
  value,
  onChange,
  testId,
  mono,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  testId: string;
  mono?: boolean;
  placeholder?: string;
}) {
  return (
    <label {...FOUND_ROW} className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1 text-xs text-muted-foreground">
      <span {...FOUND_LABEL}>{label}</span>
      <Input
        value={value}
        placeholder={placeholder}
        data-testid={testId}
        className={cn(mono && "font-mono")}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/**
 * Add a rule: a name, how it matches, the text, and the reason an agent is told. The effect
 * is not a choice, because deny is the one this build adds, so it is said in a word.
 */
export function RuleForm<K extends string>({
  kinds,
  kind,
  onKind,
  name,
  onName,
  text,
  onText,
  reason,
  onReason,
  onAdd,
  busy,
  refusal,
}: {
  kinds: ReadonlyArray<{ id: K; label: string }>;
  kind: K;
  onKind: (next: K) => void;
  name: string;
  onName: (next: string) => void;
  text: string;
  onText: (next: string) => void;
  reason: string;
  onReason: (next: string) => void;
  onAdd: () => void;
  busy: boolean;
  refusal: string | null;
}) {
  return (
    <div data-testid="settings-rule-form" className="flex flex-col gap-3 border-t py-3">
      <div className="flex flex-wrap items-end gap-3">
        <RuleField label={t("settings.rules.form.name")} value={name} onChange={onName} testId="settings-rule-name" />
        <div {...FOUND_ROW} className="flex flex-col gap-1 text-xs text-muted-foreground">
          <span {...FOUND_LABEL}>{t("settings.rules.form.match")}</span>
          <Segmented
            label={t("settings.rules.form.match")}
            testId="settings-rule-kind"
            value={kind}
            options={kinds}
            onChange={onKind}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <RuleField label={t("settings.rules.form.pattern")} value={text} onChange={onText} testId="settings-rule-pattern" mono />
        <RuleField
          label={t("settings.rules.form.reason")}
          value={reason}
          onChange={onReason}
          testId="settings-rule-reason"
          placeholder={t("settings.rules.form.reasonDefault")}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{t("settings.rules.form.effect")}</span>
        <Button variant="outline" size="sm" data-testid="settings-rule-add" disabled={busy} onClick={onAdd}>
          {t("settings.rules.add")}
        </Button>
      </div>
      {refusal && (
        <p role="alert" data-testid="settings-rule-refusal" className="m-0 text-xs text-destructive">
          {refusal}
        </p>
      )}
    </div>
  );
}

/** "Agents started outside Tervin", with the eye glyph Observed carries everywhere. */
export function ObservedNote() {
  return (
    <div {...FOUND_ROW} data-testid="settings-observed" className="flex flex-col gap-0.5 border-t py-3">
      <span {...FOUND_LABEL} className="inline-flex items-center gap-2 font-medium">
        <Eye aria-hidden className="size-3.5 text-muted-foreground" />
        {t("settings.observed.title")}
      </span>
      <span {...FOUND_LINE} className="text-xs text-muted-foreground">{t("settings.observed.line")}</span>
    </div>
  );
}

/** One agent tool: its name, the path it was found at, and Found or Not found in words. */
export function ToolRow({
  name,
  path,
  state,
  runtimeId,
}: {
  name: string;
  path: string | null;
  state: Extract<GlyphState, "found" | "notFound" | "couldNotCheck">;
  runtimeId: string;
}) {
  return (
    <SettingsRow label={name} description={path ?? undefined} mono testId={`settings-tool-${runtimeId}`}>
      <StateGlyph state={state} className="text-sm" />
    </SettingsRow>
  );
}

/** A row whose control goes somewhere else in the window. */
export function GoRow({
  label,
  description,
  action,
  onGo,
  testId,
}: {
  label: string;
  description: string;
  action: string;
  onGo: () => void;
  testId?: string;
}) {
  return (
    <SettingsRow label={label} description={description}>
      <Button variant="outline" size="sm" data-testid={testId} onClick={onGo}>
        {action}
      </Button>
    </SettingsRow>
  );
}

/**
 * Settings the design draws no row for, folded under one row that names them.
 *
 * A native `details` rather than a `GroupRow`: what is inside stays mounted, as it was when
 * it stood open on the page, so it reads from the host exactly when it did, and the browser
 * gives the summary its keyboard (Enter and Space) and its expanded state. Any number can be
 * open at once; a `GroupRow` inside one still opens one at a time.
 */
export function Fold({
  id,
  name,
  line,
  children,
}: {
  id: string;
  name: string;
  line: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      data-testid={`settings-fold-${id}`}
      className="group/fold border-t"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary {...FOUND_ROW} className="flex cursor-pointer list-none items-center justify-between gap-x-4 gap-y-2 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span {...FOUND_LABEL} className="font-medium">{name}</span>
          <span {...FOUND_LINE} className="text-xs text-muted-foreground">{line}</span>
        </span>
        <span className="inline-flex h-8 flex-none items-center gap-1.5 px-3 text-[13px] font-medium">
          {open ? t("settings.group.hideLabel") : t("settings.group.showLabel")}
          <ChevronRight aria-hidden className="size-3.5 transition-transform group-open/fold:rotate-90" />
        </span>
      </summary>
      <div className="flex flex-col pb-4 pl-4">{children}</div>
    </details>
  );
}

/**
 * A group: the row that names it and its body once opened. The body is the old section's
 * own component, drawn as it was, under the row.
 */
export function GroupRow({
  id,
  name,
  line,
  open,
  searching = false,
  onToggle,
  children,
}: {
  id: string;
  name: string;
  line: string;
  open: boolean;
  /** Mount the body out of sight, so the search reads its rows as they are drawn. */
  searching?: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const body = `settings-group-body-${id}`;
  return (
    <>
      <SettingsRow label={name} description={line} testId={`settings-group-${id}`}>
        <Button
          variant="ghost"
          size="sm"
          data-testid={`settings-nav-${id}`}
          aria-expanded={open}
          aria-controls={body}
          aria-label={t(open ? "settings.group.hide" : "settings.group.show", { name })}
          onClick={onToggle}
        >
          {open ? t("settings.group.hideLabel") : t("settings.group.showLabel")}
          <ChevronRight
            aria-hidden
            className={cn("size-3.5 transition-transform", open && "rotate-90")}
          />
        </Button>
      </SettingsRow>
      {(open || searching) && (
        <div
          id={body}
          data-settings-group={id}
          hidden={!open}
          className="flex-col gap-5 pt-2 pb-6 pl-4 [&:not([hidden])]:flex"
        >
          {children}
        </div>
      )}
    </>
  );
}
