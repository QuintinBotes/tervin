/**
 * The rows and the fixed columns every Settings section is built out of.
 *
 * The controls themselves are stock components: a switch is `Switch`, a choice among
 * fixed labels is a `ToggleGroup`, a pressable word is `Button`. What lives here is the
 * *arrangement* those controls sit in, which no stock component draws: a settings row is
 * a label, one clause saying why, and one control on the trailing edge, and a group is a
 * heading with a stack of anything under it.
 *
 * ## The columns
 *
 * Every fixed width a section reserves is named here so it can be measured. A column
 * holding a string Tervin chooses is measured against the whole vocabulary; a column
 * holding a string the *user* chose (a profile name, an ACP agent they registered, an
 * alias) cannot be made safe by any width, so it truncates and carries the whole value in
 * a `title`.
 */

import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FOUND_LABEL, FOUND_LINE, FOUND_ROW, SettingsRow } from "@/design/tervin/Settings";
import { t } from "@/lib/strings";
import { cn } from "@/lib/utils";

/**
 * Where a settings row's control sits, at the row's trailing edge.
 *
 * What 200 buys is that every control in a section lines up on one edge however long the
 * label and the clause beside it run. It is a column rather than a `flex-end`, which would
 * leave each row's control wherever its own text stopped.
 *
 * Wide enough for the two longest things that go in it: the refusal sentences, which wrap
 * to three lines here and would wrap to five in half the width, and a button whose label
 * is a state word. "Can be stopped" is 88.4px at the control type size plus the button's
 * inset on each side.
 */
export const SETTING_CONTROL_COLUMN = 200;

/**
 * The name column in a list row: a terminal profile, an agent profile, a discovered
 * runtime, a runtime with unclassified messages, an alias. Five lists, one column, so the
 * rows of all five start their second column on the same edge.
 *
 * Sized for the vocabulary Tervin ships, whose widest is "Gemini CLI (own UI)" at
 * 117.77px, and every call site truncates anyway, because four of the five hold a string
 * somebody else wrote.
 */
export const NAME_COLUMN = 150;

/** The leading label on a settings row: "Tabs", "File explorer", "Use". */
export const ROW_LABEL_COLUMN = 90;

/**
 * Where a line written *about* a row starts, when the row is led by a native radio.
 *
 * The two rows led by a `.dot` use `--field-detail-indent`, which is a sum of the terms
 * that produce it. These two cannot be: a radio's box is the user agent's, drawn by the
 * platform, and no declaration in the stylesheet and no constant here can read its width.
 * So this is the one indent in Settings that is a number rather than an argument, and it
 * is written down as such rather than left looking like the others.
 */
export const RADIO_DETAIL_INDENT = 22;

/** The shell's name, and the two supervisor words that line up under it. */
export const SHELL_COLUMN = 96;

/** An action's name in the keybinding editor, beside the chord it is bound to. */
export const ACTION_COLUMN = 190;

/** A policy rule's name, beside the reason it gives. */
export const RULE_COLUMN = 170;

/**
 * The audit log's four columns.
 *
 * The timestamp is `toLocaleString()`, so its width is the *reader's* locale rather than
 * anything this file decides: 132 held the 24-hour form and not the 12-hour one, which is
 * what a US machine draws at 136.99px, painting the seconds across the actor beside it.
 * 140 holds both forms Tervin can measure, and the column truncates for the locales it
 * cannot.
 *
 * The actor is a runtime id, and `claude-code-acp`, an id this product ships, is 98.31px
 * in Inter at 12px, the size the row is drawn at. It is also whatever id a user gave an ACP agent they registered, so
 * the width is a floor under the shipped vocabulary and the ellipsis is what handles the
 * rest.
 */
export const AUDIT_TIME_COLUMN = 140;
export const AUDIT_ACTOR_COLUMN = 99;
export const AUDIT_PHASE_COLUMN = 68;
export const AUDIT_DECISION_COLUMN = 62;

/**
 * One settings row: a label, one clause saying why, and one control on the trailing edge.
 *
 * It is the page's own `SettingsRow` (label 500, a 12px description, the control at the
 * right). `Group` below is the same row unfolded, label, explanation, and the control under
 * both, and it stays, because most of what Settings holds cannot sit beside a label: the
 * palette grid, the keybinding recorder, a list of hosts, an audit log.
 *
 * **Refused is a state, and it is a sentence rather than a greyed control.** Three rows in
 * Settings are decisions rather than gaps (window opacity, `bypassPermissions`, and the
 * signature) and a dim button beside any of them would read as "not yet". A disabled
 * control says Tervin could not; these say Tervin will not, which is a different fact and
 * the one the honesty rule is about. The row is the whole statement, so `refused` and a
 * control are mutually exclusive and the type says so.
 */
export function SettingRow({
  label,
  why,
  refused,
  testId,
  children,
}: {
  label: string;
  /** One clause. The row's own long-form evidence, where it has some, goes in `why` too. */
  why?: string;
  testId?: string;
} & (
  | { refused: string; children?: never }
  | { refused?: never; children?: ReactNode }
)) {
  return (
    <SettingsRow
      label={label}
      description={
        why && (
          // The clause holds to a measure: a settings row says one sentence, not a column.
          <span className="block text-pretty" style={{ maxWidth: "68ch" }}>
            {why}
          </span>
        )
      }
      testId={testId}
    >
      {refused ? (
        <span className="max-w-[200px] text-right text-xs text-pretty text-muted-foreground">
          {refused}
        </span>
      ) : (
        children
      )}
    </SettingsRow>
  );
}

/** A labelled group: a heading, an optional line under it, and anything at all beneath. */
export function Group({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div {...FOUND_ROW} className="flex min-w-0 flex-col gap-2 border-t py-3">
      <div className="flex flex-col gap-0.5">
        <div {...FOUND_LABEL} className="font-medium">{label}</div>
        {hint && <div {...FOUND_LINE} className="max-w-[68ch] text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** A disabled control's reason, as text beside it: a `title` is invisible without a hover. */
function Reason({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span id={id} data-slot="disabled-reason" className="text-xs text-muted-foreground">
      {children}
    </span>
  );
}

/**
 * A switch with its name beside it, its state said in a word, and its explanation after.
 *
 * **The hint is a sibling of the name, not part of it.** A control's accessible name is
 * what a rotor lists and what a voice-control user has to say, so "Jump to the bottom when
 * you type" must not be announced as its fifty-word explanation. `aria-describedby` is
 * where an explanation belongs: read after the name, and skippable.
 */
export function SwitchRow({
  on,
  onChange,
  label,
  hint,
  testId,
  disabled,
  disabledReason,
}: {
  on: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  /** On the row rather than the control, so a test reads the name, switch and sentence together. */
  testId?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string })) {
  // Derived from the label rather than taken from `useId`: React numbers `useId` off a
  // counter that walks the whole render, so the same switch drawn twice in one document gets
  // two different ids. A label is what a person reads to tell two switches apart, and a row with
  // a test id of its own can share its label with another: a plugin two hosts have.
  const hintId = `toggle-hint-${(testId ?? label).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}`;
  const reasonId = useId();
  return (
    <div {...FOUND_ROW} data-testid={testId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-2">
        <Switch
          checked={on}
          onCheckedChange={(next) => onChange(next)}
          aria-label={label}
          aria-describedby={disabled ? reasonId : hint ? hintId : undefined}
          disabled={disabled}
        />
        <span className="w-6 text-xs text-muted-foreground" aria-hidden>
          {on ? t("settings.on") : t("settings.off")}
        </span>
      </span>
      <span {...FOUND_LABEL}>{label}</span>
      {disabled && <Reason id={reasonId}>{disabledReason}</Reason>}
      {hint && (
        <span {...FOUND_LINE} id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </span>
      )}
    </div>
  );
}

/** What the old button took, kept so the Settings call sites do not change shape. */
export type SettingsButtonProps = {
  variant: "primary" | "ghost" | "danger";
  size?: "band" | "inline" | "form" | "modal";
  onClick: () => void;
  children: ReactNode;
  /** The accessible name, for a button whose child is a glyph rather than a word. */
  label?: string;
  title?: string;
  /** `aria-pressed`, for a toggle. */
  pressed?: boolean;
  describedBy?: string;
  /** May give way when the row runs out of room: a name that ellipsizes. */
  shrink?: boolean;
  testId?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string }) &
  ({ expanded?: never; controls?: never } | { expanded: boolean; controls: string });

const VARIANTS = { primary: "default", ghost: "outline", danger: "destructive" } as const;
const SIZES = { band: "sm", inline: "sm", form: "default", modal: "lg" } as const;

/**
 * A stock `Button` that keeps the rule the old one enforced: **a disabled control is never
 * silent.** The type demands the reason, and it is drawn as text beside the control and
 * joined to it with `aria-describedby`.
 */
export function SettingsButton({
  variant,
  size = "form",
  disabled,
  disabledReason,
  label,
  title,
  pressed,
  expanded,
  controls,
  describedBy,
  shrink,
  testId,
  onClick,
  children,
}: SettingsButtonProps) {
  const reasonId = useId();
  return (
    <>
      <Button
        variant={VARIANTS[variant]}
        size={SIZES[size]}
        className={cn(shrink && "min-w-0 overflow-hidden text-ellipsis")}
        disabled={disabled}
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        aria-controls={expanded === undefined ? undefined : controls}
        aria-describedby={disabled ? reasonId : describedBy}
        title={title}
        data-testid={testId}
        onClick={onClick}
      >
        {children}
      </Button>
      {disabled && <Reason id={reasonId}>{disabledReason}</Reason>}
    </>
  );
}

/**
 * `Omit` that keeps a union a union.
 *
 * `SettingsButtonProps` is two unions intersected, and a bare `Omit` over it collapses both
 * into one object of optional fields. `T extends unknown` distributes over each member, so
 * every pair the caller did not omit stays inseparable.
 */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A button that is disabled while something it started is running.
 *
 * Six controls in Settings have this shape: press it, a subprocess or a round trip
 * begins, and the control cannot be pressed again until it ends. This adds no treatment and
 * no state of its own: it chooses which of the two spellings of the button to render.
 */
export function BusyButton({
  busy,
  busyReason,
  ...rest
}: {
  busy: boolean;
  /** What is happening, in the words the reader sees: "the walk is running". */
  busyReason: string;
} & DistributiveOmit<SettingsButtonProps, "disabled" | "disabledReason">) {
  return busy ? (
    <SettingsButton {...rest} disabled={true} disabledReason={busyReason} />
  ) : (
    <SettingsButton {...rest} />
  );
}

/**
 * One choice out of a short closed set, drawn as a `ToggleGroup`.
 *
 * Eight rows in Settings choose between two and four fixed labels: the disclosure level,
 * tab position, what `+` does, which side the explorer takes, the composer's bindings, the
 * renderer, how a program's clipboard write is answered, and which Option key is Meta.
 *
 * **The chosen option's sentence is drawn under the control rather than in a `title`.**
 * One line under the row, saying what the option in force means, is readable by touch and
 * by keyboard where a tooltip is not.
 */
export function ChoiceRow<T extends string>({
  options,
  value,
  onChange,
  disabled,
  disabledReason,
  why,
  label,
}: {
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  /** The sentence for the option in force. Absent where the labels are the whole fact. */
  why?: string;
  /** The group's accessible name, where the surrounding text does not name it. */
  label?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string })) {
  const reasonId = useId();
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <ToggleGroup
        aria-label={label}
        aria-describedby={disabled ? reasonId : undefined}
        value={[value]}
        onValueChange={(next) => {
          // A press on the chosen one would empty the group; a choice of one stays chosen.
          const picked = next[0] as T | undefined;
          if (picked !== undefined && picked !== value) onChange(picked);
        }}
        disabled={disabled}
        spacing={0}
        className="rounded-lg border bg-muted p-0.5"
      >
        {options.map((o) => (
          <ToggleGroupItem
            key={o.id}
            value={o.id}
            size="sm"
            className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground"
          >
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {disabled && <Reason id={reasonId}>{disabledReason}</Reason>}
      {why && <div {...FOUND_LINE} className="text-xs text-pretty text-muted-foreground">{why}</div>}
    </div>
  );
}

/**
 * A labelled text input with an optional note under it.
 *
 * The label is a real `<label>` around the input, so the control is announced with its name;
 * the note is its description.
 */
export function TextField({
  label,
  value,
  onChange,
  testId,
  placeholder,
  spellCheck,
  note,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testId?: string;
  placeholder?: string;
  spellCheck?: boolean;
  note?: string;
}) {
  const noteId = useId();
  return (
    <label {...FOUND_ROW} className="flex min-w-0 flex-col gap-1">
      <span {...FOUND_LABEL} className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input
        type="text"
        value={value}
        placeholder={placeholder}
        spellCheck={spellCheck}
        data-testid={testId}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {note && (
        <span {...FOUND_LINE} id={noteId} className="text-xs text-muted-foreground">
          {note}
        </span>
      )}
    </label>
  );
}
