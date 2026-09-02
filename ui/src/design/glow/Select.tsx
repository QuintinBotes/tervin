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
 */

import { useId, useState } from "react";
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
  groups: SelectGroup[];
  /** The chosen row's id, or null before anything is chosen. */
  value: string | null;
  onChange: (id: string) => void;
  /** What the closed field says with nothing chosen: "Select a model". */
  placeholder: string;
  /**
   * Whether a filter box appears at the head of the open list.
   *
   * Literally `true` rather than a boolean, so `searchable={false}` cannot be written: a
   * list is either long enough to need filtering or it is not, and a call site that passes
   * `false` is one that thought about it and wrote the default.
   */
  searchable?: true;
}

export function Select({
  groups,
  value,
  onChange,
  placeholder,
  searchable,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();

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

  return (
    <div className="glow-select">
      <button
        type="button"
        className={`glow-select-field${open ? " is-open" : ""}${chosen ? "" : " is-placeholder"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        <span
          className="glow-select-tile"
          aria-hidden="true"
          // The one inline colour in the library. See the docblock.
          style={{ background: chosen ? chosen.colour : "var(--tervin-line)" }}
        >
          {chosen ? chosen.initial : "?"}
        </span>
        {chosen ? chosen.label : placeholder}
        <IconChevron className={`glow-select-chevron${open ? " is-open" : ""}`} />
      </button>
      {open ? (
        <div className="glow-select-list" id={listId} role="listbox">
          {searchable ? (
            <input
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
                  disabled={row.unavailable !== undefined}
                  onClick={() => {
                    onChange(row.id);
                    setOpen(false);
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
                    <span className="glow-select-note is-unavailable">{row.unavailable}</span>
                  ) : row.note ? (
                    <span className="glow-select-note">{row.note}</span>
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
