/**
 * The rows and the fixed columns every Settings section is built out of.
 *
 * The controls themselves come from `design/glow`: a switch is `Toggle`, a choice among
 * fixed labels is `Segmented`, a pressable word is `Button`. What lives here is the
 * *arrangement* those controls sit in, which Glow has no component for: a settings row is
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

import type { ReactNode } from "react";
import { Button, type ButtonProps } from "../../design/glow/Button";
import { Segmented } from "../../design/glow/Segmented";
import { Toggle } from "../../design/glow/Toggle";

/**
 * The section sub-nav.
 *
 * A ceiling check rather than a derivation: 186 is the width the design pins for this
 * rail, and the label's box inside it is 160, the rail less its own `--sp-2` inset on each
 * side, the item's `--sp-2` on each side, and the 2px selection edge. The longest section
 * name is well inside that, which is deliberate slack: a rail sized to its longest string
 * moves the whole content column every time a section is renamed.
 */
export const NAV_COLUMN = 186;

/**
 * Where a settings row's control sits, at the row's trailing edge.
 *
 * What 200 buys is that every control in a section lines up on one edge however long the
 * label and the clause beside it run. It is a column rather than a `flex-end`, which would
 * leave each row's control wherever its own text stopped.
 *
 * Wide enough for the two longest things that go in it: the refusal sentences, which wrap
 * to three lines here and would wrap to five in half the width, and a button whose label
 * is a state word. "Can be stopped" is 88.4px at `--text-control` plus the button's 11px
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
 * The actor is a runtime id, and `claude-code-acp`, an id this product ships, is 87.55px
 * in an 80px column. It is also whatever id a user gave an ACP agent they registered, so
 * the width is a floor under the shipped vocabulary and the ellipsis is what handles the
 * rest.
 */
export const AUDIT_TIME_COLUMN = 140;
export const AUDIT_ACTOR_COLUMN = 94;
export const AUDIT_PHASE_COLUMN = 68;
export const AUDIT_DECISION_COLUMN = 62;

/**
 * One settings row: a label, one clause saying why, and one control on the trailing edge.
 *
 * The design's row shape. `Group` below is the same row unfolded, label, explanation, and
 * the control under both, and it stays, because most of what Settings holds cannot sit in
 * a 200px column: the palette grid, the keybinding recorder, a list of hosts, an audit
 * log. What comes here is the row whose whole answer is one word, one button, or a
 * sentence saying there will not be one.
 *
 * **Refused is a state, and it is a sentence rather than a greyed control.** Three rows in
 * Settings are decisions rather than gaps (window opacity, `bypassPermissions`, and the
 * signature) and a dim button beside any of them would read as "not yet". A disabled
 * control says Tervin could not; these say Tervin will not, which is a different fact and
 * the one the honesty rule is about. The row is the whole statement, so `refused` and a
 * control are mutually exclusive and the type says so.
 *
 * **The label is the body rung and carries no weight of its own**, which is what the
 * design draws: 13.5/400 against a 12.5px clause under it. It is not `.title`, the 16/600
 * that a `Group` label wears, because a group heading names everything stacked under it
 * and a row label names one control sitting beside it.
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
    <div
      className="row setting-row"
      data-testid={testId}
      style={{
        gap: "var(--sp-7)",
        alignItems: "flex-start",
        padding: "var(--sp-6) 0",
      }}
    >
      <div className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
        {/* No class and no weight: the body rung is the element's own, and the ink is
            `--tervin-ink` by inheritance. See the header. */}
        <span style={{ fontSize: "var(--text-body)" }}>{label}</span>
        {why && (
          <span className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
            {why}
          </span>
        )}
      </div>
      <div
        className="row"
        style={{
          width: SETTING_CONTROL_COLUMN,
          flex: "none",
          justifyContent: "flex-end",
          gap: "var(--sp-2)",
        }}
      >
        {refused ? (
          <span className="meta" style={{ textAlign: "right", textWrap: "pretty" }}>
            {refused}
          </span>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/**
 * A labelled group: a heading, an optional line under it, and anything at all beneath.
 *
 * The unfolded row. It was called `Field` while Settings had a primitive of that name;
 * the name moved to Glow's single-line input, which is a different thing entirely, so
 * this one took the name that says what it is.
 */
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
    <div className="col" style={{ gap: "var(--sp-2)" }}>
      <div>
        <div className="title">{label}</div>
        {hint && (
          <div className="meta" style={{ maxWidth: "68ch", marginTop: "var(--sp-0)" }}>
            {hint}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * A switch with its name beside it, and its explanation beside that.
 *
 * Glow's `Toggle` is the switch and draws no text at all: 40 by 22, a 16px thumb, and an
 * `aria-label` because the track has nothing in it. What a settings row needs around that
 * is the visible name and, for most of them, a sentence. Both are drawn here so the
 * boundary Glow's component states stays where it is.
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
  /**
   * A `data-testid` on the row, for a switch a test has to find among several.
   *
   * On the row rather than on the control, because the control is Glow's and Glow's
   * `Toggle` deliberately takes no test id: a switch is found by the name it announces.
   * This is the address of the *row*, so a test reads the name, the switch and the
   * sentence together, which is what the row is.
   */
  testId?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string })) {
  // Derived from the label rather than taken from `useId`, which is this codebase's idiom
  // for an `aria-describedby` target: React numbers `useId` off a counter that walks the
  // whole render, so the same switch drawn twice in one document gets two different ids
  // and `components.dom.test.tsx`'s chrome comparison reads that as a component branching
  // on the theme. A label is what a person reads to tell two switches apart.
  const hintId = `toggle-hint-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="row" data-testid={testId} style={{ gap: "var(--sp-2)" }}>
      {disabled ? (
        <Toggle
          on={on}
          onChange={onChange}
          label={label}
          disabled
          disabledReason={disabledReason}
        />
      ) : (
        <Toggle
          on={on}
          onChange={onChange}
          label={label}
          describedBy={hint ? hintId : undefined}
        />
      )}
      <span>{label}</span>
      {/* The hint stands as its own sentence. The `--sp-2` gap on the wrapper is what
          separates it from the name, so nothing has to be punctuated in front of it. */}
      {hint && (
        <span className="meta" id={hintId} style={{ textWrap: "pretty" }}>
          {hint}
        </span>
      )}
    </div>
  );
}

/**
 * `Omit` that keeps a union a union.
 *
 * `ButtonProps` is two unions intersected, `disabled`/`disabledReason` and
 * `expanded`/`controls`, and a bare `Omit` over it collapses both into one object of
 * optional fields: the members stop being tied together, and a spread of the result then
 * satisfies neither arm of either. `BusyButton` below spreads exactly that, so without this
 * the file does not compile the moment a second pair is added, which is what happened when
 * the disclosure pair became a union.
 *
 * `T extends unknown` is the distribution: it maps over each member of the union rather
 * than over the union, so what comes back is `Omit<A, K> | Omit<B, K>` and every pair the
 * caller did not omit stays inseparable.
 */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A Glow `Button` that is disabled while something it started is running.
 *
 * Six controls in Settings have this shape: press it, a subprocess or a round trip
 * begins, and the control cannot be pressed again until it ends. Glow's `Button` takes
 * `disabled` and `disabledReason` as a union, so a caller writing `disabled={busy}` does
 * not compile, which is the type doing its job: a disabled control that says nothing is
 * the instant reject and the union is what makes it unwritable.
 *
 * What the union costs at a call site is the same eight-line ternary six times, so it is
 * written once here. This adds no treatment and no state of its own: it chooses which of
 * the two spellings of `Button` to render and nothing else.
 */
export function BusyButton({
  busy,
  busyReason,
  ...rest
}: {
  busy: boolean;
  /** What is happening, in the words the reader sees: "the walk is running". */
  busyReason: string;
} & DistributiveOmit<ButtonProps, "disabled" | "disabledReason">) {
  return busy ? (
    <Button {...rest} disabled={true} disabledReason={busyReason} />
  ) : (
    <Button {...rest} />
  );
}

/**
 * One choice out of a short closed set, drawn as Glow's `Segmented`.
 *
 * Seven rows in Settings choose between two and four fixed labels: the disclosure level,
 * tab position, what `+` does, which side the explorer takes, the composer's bindings, the
 * renderer, and how a program's clipboard write is answered. Every one of them is the
 * control Glow draws for exactly this, so the wrapper here adds only the two things a
 * settings row needs and the component deliberately does not carry.
 *
 * **The chosen option's sentence is drawn under the control rather than in a `title`.**
 * Each of these rows had a per-option tooltip, which is not readable by touch, by
 * keyboard, or by anyone who does not hover. One line under the row, saying what the
 * option in force means, is the same information where it can be read.
 */
export function ChoiceRow<T extends string>({
  options,
  value,
  onChange,
  disabled,
  disabledReason,
  why,
}: {
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  /** The sentence for the option in force. Absent where the labels are the whole fact. */
  why?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string })) {
  return (
    <>
      {disabled ? (
        <Segmented
          options={options}
          value={value}
          onChange={(id) => onChange(id as T)}
          disabled
          disabledReason={disabledReason}
        />
      ) : (
        <Segmented options={options} value={value} onChange={(id) => onChange(id as T)} />
      )}
      {why && (
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          {why}
        </div>
      )}
    </>
  );
}
