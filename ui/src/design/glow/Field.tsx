/**
 * A single-line field, and the one it exists for: the name of an environment variable.
 *
 * **A secret field takes the name of a variable, never a value. Nothing is stored.** That
 * is the design sheet's own caption above this row, and it is a *component* rule for the
 * reason `docs/COMPONENTS.md` gives about the permission card: the plausible, well-meant
 * change is to show what the name resolves to so the reader can check it, and it puts a
 * credential on screen and into every screenshot of that screen. There is no code path here
 * that could resolve one: the masked note arrives as a string the caller already masked,
 * and this component neither reads the environment nor holds a value.
 *
 * The `type` stays `text` even for a secret name, deliberately. A password input hides the
 * characters, and hiding `ANTHROPIC_API_KEY` makes it unreadable while protecting nothing:
 * the name is not the secret.
 *
 * **The mono face follows the kind rather than the component.** A secret name is set in
 * `--font-meta`, the chrome's own mono, because the caps, the underscores and the fixed
 * advance are what tell a reader this is a name a program will look up. A `text` field is
 * not machine vocabulary and stays in the interface face; setting both in mono makes an
 * ordinary input look like a terminal. `--font-meta` and not `--font-mono` for the reason
 * `base.css` gives at `.section-label`: the terminal's face is a user setting and a
 * variable's name is Tervin's own chrome.
 *
 * Three states, and each says a different thing about the world. `resolved` says the
 * variable is set and shows the masked tail so somebody can tell *which* key is in play.
 * `unset` says it is not set, in words, with the edge marked: the honest refusal rather
 * than an empty field that looks like it might work. `idle` is a field nobody has answered
 * for yet, which is neither of those and must not be drawn as either.
 */

import { useId, type KeyboardEvent as ReactKeyboardEvent } from "react";

/** What the field holds: ordinary text, or the name of an environment variable. */
export type FieldKind = "text" | "secret-name";

/** What is known about the value behind the name. */
export type FieldState = "resolved" | "unset" | "idle";

export interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  kind: FieldKind;
  /** Browser spell-checking, off for a search box over paths and commands. */
  spellCheck?: boolean;
  /** The autocomplete hint a browser honours; "off" for a filter over the reader's own data. */
  autoComplete?: string;
  state?: FieldState;
  /**
   * The line under the field.
   *
   * On `resolved` it is the caller's already-masked string, `resolves to sk-ant-••••4f2a`,
   * because only the caller knows what was found and how much of it may be shown. On
   * `unset` it defaults to the one sentence that state has to say, so twenty call sites do
   * not write twenty versions of it.
   */
  note?: string;
  /**
   * The grey text in an empty field: what a value looks like, or what happens if it is
   * left empty.
   *
   * Never the label. A placeholder disappears the moment somebody types, so a field whose
   * only name is its placeholder is a field with no name at all once it has a value in it,
   * which is why `label` is required and this is not.
   */
  placeholder?: string;
  /**
   * A `data-testid`, for a field a test has to find among several.
   *
   * `Button`'s prop of the same name, for the reason that one gives: a label is copy and a
   * test id is an address, and deriving one from the other makes rewording a field a
   * change to every file that looks for it.
   */
  testId?: string;
  /**
   * A key handler, for the one form whose submit is bound to Return inside the field.
   *
   * The narrow case rather than a general escape hatch: a form with one text field and one
   * button, where Return in the field is what everybody expects to submit it. Anything
   * that needs more than that is a form, and a form is the call site's.
   */
  onKeyDown?: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
}

/**
 * What an unset variable says when the caller has nothing more specific.
 *
 * One sentence rather than a per-site string: it is the same fact everywhere, and a
 * default is what stops it becoming "not found", "missing" and "not configured" in three
 * different panels.
 */
const UNSET = "not set in your environment";

export function Field({
  label,
  value,
  onChange,
  kind,
  state = "idle",
  note,
  placeholder,
  spellCheck,
  autoComplete,
  testId,
  onKeyDown,
}: FieldProps) {
  // Per instance: a fixed id would put a duplicate in the document and point every label
  // at the first field, which nothing reports.
  const fieldId = useId();
  const noteId = useId();

  const text = state === "unset" ? (note ?? UNSET) : note;
  const classes = ["glow-field"];
  // The mono face follows the kind and not the state: a variable's name is machine
  // vocabulary in every state it can be in, and an ordinary text field is never machine
  // vocabulary. Setting both in mono makes a branch prefix look like a terminal.
  if (kind === "secret-name") classes.push("is-secret-name");
  if (state !== "idle") classes.push(`is-${state}`);
  else if (kind === "secret-name") classes.push("is-idle");

  return (
    <>
      <label htmlFor={fieldId}>{label}</label>
      <input
        id={fieldId}
        // Never `password`: this holds a variable's name, and the name is not the secret.
        type="text"
        className={classes.join(" ")}
        value={value}
        placeholder={placeholder}
        spellCheck={spellCheck}
        autoComplete={autoComplete}
        data-testid={testId}
        aria-describedby={text ? noteId : undefined}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {text ? (
        <span className={`glow-field-note is-${state}`} id={noteId}>
          {text}
        </span>
      ) : null}
    </>
  );
}
