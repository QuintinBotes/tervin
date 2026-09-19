/**
 * The model picker, and the one control in this library that has to explain a refusal per
 * row rather than per control.
 *
 * Everything else that can be disabled is disabled as a whole and says why once, beside
 * itself, in `.glow-reason`. A select is a list of offers and the reason belongs to the
 * offer: `codex not found on PATH` is true of one row and false of the four around it. So
 * an unavailable row carries its own sentence, at the right of the row where the runtime
 * would have been, in red, and is not selectable. That is the design's own layout and it is
 * also the only place a sentence fits.
 *
 * **A row that cannot be chosen is still drawn.** Filtering it out would leave a list that
 * silently disagrees with what the reader knows they installed, and "GPT-5.2 is not here"
 * is a much worse answer than "GPT-5.2: codex not found on PATH". This is the honesty rule
 * at the size of a list row: Tervin says what it observed rather than showing only what
 * worked.
 *
 * **`colour` is the one prop in this library that carries a colour, and it is deliberate.**
 * Every other colour here is a `--tervin-*` token, because a component must never ask which
 * chrome it is in. A provider's brand hue is not Tervin's: Anthropic's terracotta is the
 * same terracotta under Paper as under Glow, and putting it in `ChromeTokens` would mean a
 * chrome could restyle somebody else's mark. So it arrives from the call site, is written
 * to a `background` and nothing else, and the ink on it is `--tervin-accent-ink`, which is
 * the near-black the design writes on every filled surface.
 *
 * **The runtime line under the field is the caller's.** "Runs on Claude Code 2.1 at
 * /opt/homebrew/bin/claude" is a fact about a resolved binary that only the surface has,
 * and a component that formatted it would be guessing at a path.
 *
 * **An unavailable row is `aria-disabled` and not `disabled`, and the difference is who
 * hears the reason.** A `disabled` button is out of the tab order, so in a screen reader's
 * focus mode there is no way to land on it: the row is drawn, greyed and worded, and the
 * one reader who most needs the sentence never reaches it. `aria-disabled` keeps the row
 * where the arrows can put the keyboard and leaves refusing the choice to this component,
 * which it does in the handler rather than in the browser.
 *
 * The arrows therefore move over **every** row rather than only the selectable ones. That
 * is the ARIA practice for a listbox and it is the whole point of the attribute: a row
 * nobody can reach is a row whose reason is unannounced, which is the defect the change was
 * made for. Enter and a click still do nothing on one, so "reachable" and "selectable" stay
 * two different things.
 *
 * Each row's name is the model and each row's *description* is whatever is at its right,
 * the runtime or the refusal. Not both in the name: a row whose accessible name is
 * "GPT-5.2 codex not found on PATH" reads as a model with a strange title, and every other
 * reason in this library is a description joined by `aria-describedby` for the same reason.
 */

import { useEffect, useId, useRef, useState } from "react";
import { IconChevron } from "./icons";

/** One offer in the list. */
export interface SelectRow {
  id: string;
  label: string;
  /** The letter in the tile: `A` for Anthropic, `O` for OpenAI, `L` for a local model. */
  initial: string;
  /**
   * The provider's own colour, as a CSS colour.
   *
   * Not a token, and the docblock above argues why. It is written to a `background` and is
   * never composited, mixed or read back, so a value this component cannot parse costs a
   * wrong tile rather than a broken rule.
   */
  colour: string;
  /** The runtime, drawn muted at the right of the row: `Claude Code 2.1`. */
  note?: string;
  /** Why this row cannot be chosen. Present means unavailable; the text is the reason. */
  unavailable?: string;
}

export interface SelectGroup {
  /** `Anthropic`, `OpenAI`, `Google`, `Local`: the provider, in mono uppercase. */
  label: string;
  rows: SelectRow[];
}

export interface SelectProps {
  /** The question this picker answers, distinct from the selected row's name. */
  label?: string;
  groups: SelectGroup[];
  /** The chosen row's id, or null before anything is chosen. */
  value: string | null;
  onChange: (id: string) => void;
  /** What the closed field says with nothing chosen: "Select a model". */
  placeholder: string;
  /** The scope's full meaning when the field's own words abbreviate it. */
  title?: string;
  /**
   * Whether a filter box appears at the head of the open list.
   *
   * Literally `true` rather than a boolean, so `searchable={false}` cannot be written: a
   * list is either long enough to need filtering or it is not, and a call site that passes
   * `false` is one that thought about it and wrote the default.
   */
  searchable?: true;
  /**
   * Which rung the closed field is drawn at. The list below it is unchanged either way.
   *
   * `field` is the form's 44 and is the default: a labelled picker in a modal or a settings
   * row, which is every call site this component was built for. `chip` is 28 at the chip
   * corner with the metadata type rung, for a picker that sits *inside a band* beside
   * running text — `Tervin.dc.html:259` draws the composer's inline model control that way,
   * and a 44px field in a composer's own control row is the tallest thing in it by 16px.
   *
   * **The rung is all that moves.** The design's inline control is a chip that *cycles*
   * through three models on press and carries the tooltip "Model for this Thread"; ours
   * stays a picker and keeps its own label, because a cycling control cannot say which of
   * the three it is about to land on and because nothing in this tree changes a running
   * session's model — the label that says "applies to the next launch" is the fact, and a
   * form that cannot carry it is a form this control may not take.
   *
   * **The band rung draws no tile, and the open list still does.** `Tervin.dc.html:259`
   * draws the whole of the design's inline control as this rung, six pixels of gap, eight
   * of padding, a 6px dot and a word. A 22px square carrying the first capital of the word
   * next to it costs 32px of a band that is 696px wide on the surface this rung exists
   * for, and both call sites at this rung pass `var(--tervin-line)` for `colour` because neither a
   * profile nor a model reports a provider: the square is a mark with nothing to mark,
   * which is the decoration CLAUDE.md rejects by name. The design's dot is not drawn in its
   * place for the same reason — a grey dot is the same absence one sixteenth the size.
   *
   * A row in the open list keeps its tile, because that is where a provider's hue reads:
   * eleven models scanned in one pass is the one place a colour separates them.
   */
  size?: SelectSize;
}

/** Which rung the closed field is drawn at. Roles, as everywhere else in this library. */
export type SelectSize = "chip" | "field";

export function Select({
  label,
  groups,
  value,
  onChange,
  placeholder,
  searchable,
  title,
  size = "field",
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const filter = useRef<HTMLInputElement>(null);

  const rows = groups.flatMap((group) => group.rows);
  const chosen = rows.find((row) => row.id === value) ?? null;

  // Matched on the label alone. The runtime note is muted text about *how* a model runs
  // and typing "claude code" to find Opus would make the filter answer a question the
  // reader did not ask.
  const needle = query.trim().toLowerCase();
  const visible = groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => row.label.toLowerCase().includes(needle)),
    }))
    .filter((group) => group.rows.length > 0);

  /** Every row the arrows walk, in the order they are drawn. */
  const options = (): HTMLElement[] =>
    [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];

  /** Closed, with the keyboard put back on the field rather than dropped on `<body>`. */
  const close = () => {
    setOpen(false);
    field.current?.focus();
  };

  // Opening puts the keyboard on the chosen row, or on the first where nothing is chosen
  // yet. In an effect rather than in the click handler because the list does not exist
  // until the render after the one that opened it.
  useEffect(() => {
    if (!open) return;
    const rendered = options();
    const at = rendered.findIndex((row) => row.getAttribute("aria-selected") === "true");
    rendered[at < 0 ? 0 : at]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // `pointerdown` and not `click`, so a press that starts outside closes the list before
    // whatever it landed on acts on it: a press that both dismissed a menu and answered the
    // control underneath is the one behaviour a reader reports as the interface being
    // jumpy. The field is inside the root, so pressing it here does nothing and its own
    // click still toggles.
    const away = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && root.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  /** Move the keyboard to the row at `at`, clamped to the ends rather than wrapping. */
  const moveTo = (at: number) => {
    const rendered = options();
    if (rendered.length === 0) return;
    rendered[Math.min(rendered.length - 1, Math.max(0, at))]?.focus();
  };

  /** Choose a row, unless it is one this machine cannot offer. */
  const choose = (row: SelectRow) => {
    if (row.unavailable !== undefined) return;
    onChange(row.id);
    close();
  };

  return (
    <div
      ref={root}
      className="glow-select"
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          // A local surface: an Escape meant for this list must not also close the dialog
          // it is drawn inside, which is the same call `Kebab` makes one file over.
          event.stopPropagation();
          event.preventDefault();
          close();
          return;
        }
        // **Home and End belong to the caret while the filter box has the keyboard.**
        // Both natively move the insertion point to the ends of the text, and a list that
        // took them would make somebody who mistyped a model's name unable to get back to
        // the start of what they typed without the mouse. The arrows are the other way
        // round and deliberately so: entering the list from the search box is what a
        // reader expects of every combobox they have used, and neither arrow does anything
        // useful in a single-line input.
        const inFilter = event.target === filter.current;
        const rendered = options();
        const at = rendered.indexOf(document.activeElement as HTMLElement);
        if (event.key === "ArrowDown") moveTo(at + 1);
        else if (event.key === "ArrowUp") moveTo(at - 1);
        else if (event.key === "Home" && !inFilter) moveTo(0);
        else if (event.key === "End" && !inFilter) moveTo(rendered.length - 1);
        else return;
        // Only after one of the four matched, which is what leaves Home and End in the
        // filter box untouched: a `preventDefault` above this line would have taken them
        // from the caret whether or not the branch above claimed the key.
        event.preventDefault();
      }}
    >
      <button
        ref={field}
        aria-label={label}
        type="button"
        className={`glow-select-field is-${size}${open ? " is-open" : ""}${
          chosen ? "" : " is-placeholder"
        }`}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        {size === "field" ? (
          <span
            className="glow-select-tile"
            aria-hidden="true"
            // The one inline colour in the library. See the docblock.
            style={{ background: chosen ? chosen.colour : "var(--tervin-line)" }}
          >
            {chosen ? chosen.initial : "?"}
          </span>
        ) : null}
        {chosen ? chosen.label : placeholder}
        <IconChevron className={`glow-select-chevron${open ? " is-open" : ""}`} />
      </button>
      {open ? (
        <div ref={list} className="glow-select-list" id={listId} role="listbox">
          {searchable ? (
            <input
              ref={filter}
              className="glow-field"
              aria-label="Filter models"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          {visible.map((group) => (
            <div key={group.label}>
              <div className="glow-select-group">{group.label}</div>
              {group.rows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  role="option"
                  className="glow-select-row"
                  aria-selected={row.id === value}
                  // `aria-disabled` and not `disabled`, so the row stays where the arrows
                  // can reach it and its reason is announced. Refusing the choice is this
                  // component's job rather than the browser's; `choose` does it.
                  aria-disabled={row.unavailable !== undefined ? true : undefined}
                  // The name is the model and the description is whatever is at the row's
                  // right, so a refusal is a description rather than part of a title.
                  aria-label={row.label}
                  aria-describedby={
                    row.unavailable !== undefined || row.note ? `${listId}-${row.id}` : undefined
                  }
                  // One stop for the list rather than one per row: the field is what Tab
                  // reaches and the arrows move within, which is the listbox pattern.
                  tabIndex={-1}
                  onClick={() => choose(row)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    choose(row);
                  }}
                >
                  <span
                    className="glow-select-tile"
                    aria-hidden="true"
                    style={{ background: row.colour }}
                  >
                    {row.initial}
                  </span>
                  {row.label}
                  {/* The reason takes the note's slot rather than sitting beside it: a row
                      that cannot be chosen has no runtime to report, so the two never
                      compete for the space and the reader's eye lands in one place. */}
                  {row.unavailable !== undefined ? (
                    <span className="glow-select-note is-unavailable" id={`${listId}-${row.id}`}>
                      {row.unavailable}
                    </span>
                  ) : row.note ? (
                    <span className="glow-select-note" id={`${listId}-${row.id}`}>
                      {row.note}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
